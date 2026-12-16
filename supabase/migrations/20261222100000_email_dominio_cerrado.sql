-- El dominio de email lo escribe solo el sistema, después de revisar el permiso: todos los hoteles
-- comparten la cuenta de Resend, y con esta tabla abierta uno podría mandar con el dominio de otro.
drop policy email_domains_insert on public.email_domains;
drop policy email_domains_update on public.email_domains;
drop policy email_domains_delete on public.email_domains;
