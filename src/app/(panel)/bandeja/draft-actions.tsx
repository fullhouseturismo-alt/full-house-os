"use client";
// Botones de un borrador del vendedor IA: aprobar (sale tal cual), editar (sale con los cambios
// y se guarda el original para aprender) o descartar.
import { useActionState, useState } from "react";
import { Check, Pencil, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { decideDraftAction, type ActionState } from "./actions";
import { attempt } from "@/lib/load-error";

const initial: ActionState = { ok: false, message: null };

export function DraftActions({
  messageId,
  conversationId,
  body,
}: {
  messageId: string;
  conversationId: string;
  body: string;
}) {
  const [editing, setEditing] = useState(false);
  const [state, action, pending] = useActionState(
    async (prev: ActionState, data: FormData) => {
      const result = await attempt(() => decideDraftAction(prev, data));
      if (result.ok) setEditing(false);
      return result;
    },
    initial,
  );

  return (
    <form
      action={action}
      className="mt-2 space-y-2"
      data-testid="draft-actions"
    >
      <input type="hidden" name="messageId" value={messageId} />
      <input type="hidden" name="conversationId" value={conversationId} />
      {editing && (
        <textarea
          name="body"
          defaultValue={body}
          rows={5}
          aria-label="Texto del borrador"
          className="w-full rounded-lg border border-input bg-background p-2 text-sm"
        />
      )}
      <div className="flex flex-wrap gap-1.5">
        {editing ? (
          <>
            <Button
              type="submit"
              name="decision"
              value="edit"
              size="xs"
              disabled={pending}
            >
              <Check /> Mandar editado
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setEditing(false)}
            >
              Cancelar
            </Button>
          </>
        ) : (
          <>
            <Button
              type="submit"
              name="decision"
              value="approve"
              size="xs"
              disabled={pending}
            >
              <Check /> Aprobar
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setEditing(true)}
            >
              <Pencil /> Editar
            </Button>
            <Button
              type="submit"
              name="decision"
              value="reject"
              variant="ghost"
              size="xs"
              disabled={pending}
            >
              <X /> Descartar
            </Button>
          </>
        )}
      </div>
      {state.message && (
        <p className="text-xs text-destructive">{state.message}</p>
      )}
    </form>
  );
}
