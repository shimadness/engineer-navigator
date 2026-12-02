"use server";

// ペットとの「会話」（竹）。好物ヒントを返すだけの「話しかける」とは別機能。
//
// 汎用チャットと違うのは、その子が **飼い主の週報・スキル・ダンジョンの戦果・
// 前回の会話** を知った状態で喋ること（src/lib/pets/talk-context.ts）。
//
// コスト設計: 1往復=AI1回。既存の assertAiAllowed（分/日/全体上限）に乗せたうえで、
// さらに会話専用の日次上限を別に設ける（会話だけで1日の枠を食い潰さないため）。
//
// 記憶: 同じ1回の応答の中で「覚えておくこと」も一緒に返させる（抽出のための
// 追加のAI呼び出しをしない＝コストが増えない）。

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireFullAccountUser } from "@/lib/guest";
import { assertAiAllowed, AiBlockedError } from "@/lib/usage";
import { completeJson, LlmJsonError } from "@/lib/ai/client";
import { toStance } from "@/lib/ai/stance";
import { speciesById } from "@/lib/pets/species";
import {
  loadTalkContext,
  renderTalkContext,
  PET_TALK_KIND,
} from "@/lib/pets/talk-context";
import { renderPersona } from "@/lib/pets/persona";
import { buildTalkSystem, personaSheetEnabled } from "@/lib/pets/talk-prompt";

/** 会話の日次上限（往復数）。AI全体の枠とは別に、会話だけで枠を使い切らないよう絞る */
const TALK_PER_DAY = Number(process.env.PET_TALK_PER_DAY ?? 10);
/** 1回の会話で持ち回す履歴の上限（プロンプト肥大の防止） */
const MAX_TURNS = 12;
/** 覚えておける記憶の総数。超えたら古いものから捨てる */
const MEMORY_MAX = 12;

export type TalkTurn = { role: "user" | "pet"; text: string };

export type TalkResult =
  | { ok: true; reply: string; remaining: number; remembered: string | null }
  | { ok: false; error: string };

/** きょうあと何回話せるか */
export async function talkRemaining(): Promise<number> {
  const user = await requireFullAccountUser();
  const dayAgo = new Date(Date.now() - 24 * 60 * 60_000);
  const used = await prisma.aiUsage.count({
    where: { userId: user.id, kind: PET_TALK_KIND, blocked: false, createdAt: { gte: dayAgo } },
  });
  return Math.max(0, TALK_PER_DAY - used);
}

/**
 * ペットと1往復ぶん会話する。
 * transcript はクライアントが持っている会話履歴（サーバーは保存しない＝会話は流れるもの）。
 * 覚えておく価値のあることだけ PetMemory に残る。
 */
export async function petTalk(
  petId: string,
  message: string,
  transcript: TalkTurn[]
): Promise<TalkResult> {
  const user = await requireFullAccountUser();
  const text = (message ?? "").trim();
  if (!text) return { ok: false, error: "なにか はなしかけてみてね。" };
  if (text.length > 300) {
    return { ok: false, error: "ちょっと ながいかも。300文字までで お願い。" };
  }

  const ctx = await loadTalkContext(user.id, petId);
  if (!ctx) return { ok: false, error: "この子とは いま はなせません。" };
  const pet = await prisma.pet.findUnique({ where: { id: petId } });
  const species = pet && speciesById(pet.speciesId);
  if (!pet || !species) return { ok: false, error: "この子の じょうほうが みつかりません。" };

  // 会話専用の日次上限（AI全体の枠より先に判定する）
  const remainingBefore = await talkRemaining();
  if (remainingBefore <= 0) {
    return {
      ok: false,
      error: "きょうは たくさん おしゃべりしたね。また あした はなそう。",
    };
  }

  try {
    await assertAiAllowed(user.id, PET_TALK_KIND);
  } catch (e) {
    if (e instanceof AiBlockedError) return { ok: false, error: e.userMessage };
    throw e;
  }

  const log = transcript
    .slice(-MAX_TURNS)
    .map((t) => `${t.role === "user" ? "飼い主" : ctx.petName}: ${t.text.slice(0, 300)}`)
    .join("\n");

  // 同じ家のなかま（キャラ設定の「なかま」欄に呼び名つきで出す）
  const housemates = personaSheetEnabled()
    ? await prisma.pet.findMany({
        where: { userId: user.id, id: { not: petId } },
        select: { speciesId: true, name: true },
        orderBy: { befriendedAt: "asc" },
      })
    : [];

  const system = buildTalkSystem({
    petName: ctx.petName,
    speciesName: species.name,
    aiPersona: species.aiPersona,
    persona: personaSheetEnabled() ? renderPersona(species.id, housemates) : null,
    stance: toStance(user.mentorStance),
    context: renderTalkContext(ctx),
  });

  let data: { reply?: string; remember?: string };
  try {
    ({ data } = await completeJson<{ reply?: string; remember?: string }>({
      system,
      user: `これまでの会話:\n${log || "(まだ話していない)"}\n\n飼い主: ${text}`,
      maxTokens: 400,
    }));
  } catch (e) {
    // JSONでなく素の文章で返ってきた場合、その文章はそのまま返事として使える。
    // ここでエラーにすると、ちゃんと喋れているのに1往復むだになる
    if (e instanceof LlmJsonError && e.raw.trim()) {
      data = { reply: e.raw.trim() };
    } else {
      console.error("petTalk failed:", e);
      return {
        ok: false,
        error: "いま うまく はなせなかった…。すこし じかんを おいてね。",
      };
    }
  }

  const reply = String(data?.reply ?? "").trim().slice(0, 300);
  if (!reply) {
    return { ok: false, error: "うまく ことばが でてこなかったみたい。もういちど どうぞ。" };
  }

  // 覚えておくことがあれば保存し、古い記憶は捨てる
  const remember = String(data?.remember ?? "").trim().slice(0, 120);
  if (remember) {
    await prisma.petMemory.create({ data: { petId, text: remember } });
    const old = await prisma.petMemory.findMany({
      where: { petId },
      orderBy: { createdAt: "desc" },
      skip: MEMORY_MAX,
      select: { id: true },
    });
    if (old.length) {
      await prisma.petMemory.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
    }
  }

  revalidatePath("/home");
  return {
    ok: true,
    reply,
    remaining: Math.max(0, remainingBefore - 1),
    remembered: remember || null,
  };
}
