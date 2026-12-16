"use client";
// Falla antes de poder armar el panel (por ejemplo, la lista de alojamientos) o en una página pública.
import { LoadError } from "@/components/load-error";

export default function PageError(props: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return <LoadError {...props} />;
}
