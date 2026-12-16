"use server";
// Baja y preferencias desde el link del email. La llave es el id del envío.
import { redirect } from "next/navigation";
import { TopicSchema, TOPICS, type Topic } from "@/domain/email/content";
import { savePreferences, unsubscribeSend } from "@/domain/email/unsubscribe";
import { loadSend } from "@/integrations/email-public";
import { createServiceClient } from "@/lib/supabase/service";

async function open(fd: FormData) {
  const db = createServiceClient();
  const s = await loadSend(db, String(fd.get("sendId") ?? ""));
  if (!s) throw new Error("Ese email ya no existe.");
  return { db, send: s.send };
}

export async function unsubscribeAction(fd: FormData): Promise<void> {
  const { db, send } = await open(fd);
  await unsubscribeSend(db, send, "link");
  redirect(`/e/${send.id}`);
}

export async function savePreferencesAction(fd: FormData): Promise<void> {
  const { db, send } = await open(fd);
  const wanted = new Set(
    fd.getAll("topics").flatMap((t) => {
      const p = TopicSchema.safeParse(t);
      return p.success ? [p.data] : [];
    }),
  );
  await savePreferences(db, send, {
    monthly: fd.get("frequency") === "monthly",
    mutedTopics: (Object.keys(TOPICS) as Topic[]).filter((t) => !wanted.has(t)),
  });
  redirect(`/e/${send.id}?ok=1#preferencias`);
}
