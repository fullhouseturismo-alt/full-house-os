# Modelo de datos

Postgres en Supabase. Nombres en inglés y `snake_case`. Toda tabla de negocio lleva `org_id` (y `property_id` cuando aplica), `created_at timestamptz default now()`, `updated_at` con trigger, y RLS activada. Plata en centavos (`bigint`) con `currency text default 'ARS'`.

Esta especificación es el punto de partida. El subagente `arquitecto-datos` la convierte en migraciones, puede agregar índices y columnas técnicas, y debe actualizar este archivo si cambia algo de fondo.

## Multi-cliente

```
organizations       id, kind org_kind, name, slug unique, settings jsonb, is_demo bool
agency_clients      agency_org_id, client_org_id, access_level (full | commercial) default 'full'   (PK compuesta) qué agencia opera a qué cliente y con qué nivel de acceso
properties          id, org_id, name, slug, type property_type, city, province, country 'AR',
                    timezone 'America/Argentina/Buenos_Aires', currency 'ARS',
                    source_of_truth availability_source, settings jsonb, is_demo bool
memberships         user_id (auth.users), org_id, property_id null = todo el org, role member_role
profiles            user_id PK, full_name, phone_e164
destination_members destination_org_id, property_id, consent_at   (fase 2, observatorio)
audit_log           id, org_id, user_id, action, entity, entity_id, diff jsonb
```

`properties.settings` guarda: `bot_mode` por intención, `deposit_pct`, `quiet_hours`, `followup_steps`, presupuestos mensuales de IA y WhatsApp, horario de atención humana, tono del bot, datos de contacto del encargado para alertas, `fiscal` (datos de ARCA), `registration_fields` (campos de la ficha de pasajeros), `occupancy_targets` (objetivo por mes para el relleno de fechas flojas), `daily_close_time`, `direct_booking_bonus`.

### Seguridad por fila

```sql
-- Organizaciones a las que el usuario tiene acceso: las propias y, si es de una agencia, las de sus clientes.
create or replace function public.user_org_ids()
returns setof uuid language sql stable security definer set search_path = public as $$
  select m.org_id from memberships m where m.user_id = auth.uid()
  union
  select ac.client_org_id
  from agency_clients ac
  join memberships m on m.org_id = ac.agency_org_id
  where m.user_id = auth.uid() and m.role in ('agency_admin', 'agency_analyst')
$$;

create or replace function public.has_org_access(target uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select target in (select public.user_org_ids())
$$;

create or replace function public.has_org_role(target uuid, roles member_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from memberships m
    where m.user_id = auth.uid() and m.org_id = target and m.role = any(roles)
  ) or exists (
    select 1 from agency_clients ac join memberships m on m.org_id = ac.agency_org_id
    where ac.client_org_id = target and m.user_id = auth.uid() and m.role = 'agency_admin'
  )
$$;
```

Reglas:
- Lectura: `using (public.has_org_access(org_id))`.
- Escritura desde la interfaz: con la sesión del usuario y `has_org_role(org_id, array[...])` según la tabla.
- Webhooks y tareas de Trigger.dev usan la clave secreta (saltean RLS) y **siempre** filtran por `org_id` explícito. Esto se revisa en `/revisar`.
- `housekeeping` y `maintenance` solo leen `tasks`, `units` y `housekeeping_logs` de su alojamiento.
- `guest_registrations.document_number_encrypted` y las fotos de documento solo los leen `owner`, `manager` y `reception`, a través de una función que deja registro en `audit_log`.
- `reception` no ve costos, pauta ni facturación de Full House.
- **Nivel de acceso de Full House por cliente** (`agency_clients.access_level`, lo elige el dueño al darse de alta y lo puede cambiar):
  - `full`: Full House ve todo, como el dueño.
  - `commercial`: Full House ve pauta, conversaciones, oportunidades, huéspedes, reservas (con su valor, necesario para atribución y ROAS), campañas y satisfacción. **No** ve `folios`, `folio_items`, `cash_sessions`, `cash_movements`, `invoices`, `guest_registrations` ni las vistas de finanzas totales (`v_cash_projection`, ingresos totales, costos fijos). Se implementa con la función `has_finance_access(org_id)`: verdadera para `owner` y `manager` del hotel, y para `agency_admin` solo si el nivel es `full`. Test obligatorio en `tests/rls/`.
- `destination_viewer` no lee ninguna tabla de negocio: solo vistas agregadas del esquema `destination`.
- Cada tabla nueva tiene un test en `tests/rls/` con dos hoteles que intenta leer y escribir cruzado.

Funciones agregadas en la migración del día 1 (además de las de arriba):

- `has_direct_role(org, roles)`: rol propio en la organización, sin contar el acceso por agencia (lo usa `agency_clients`: el nivel de acceso lo cambia solo el dueño).
- `has_property_access(property)` y `can_see_property(org, property)`: membresía de todo el org, del alojamiento puntual, o agencia que lo opera. La política de `properties` usa la segunda porque recibe los datos de la fila.
- `is_agency_member(roles)`: es miembro de la organización agencia.
- `create_client_property(...)`: alta de cliente + `agency_clients` + primer alojamiento + `audit_log`, solo para `agency_admin`. Las organizaciones no se crean de otra forma desde la interfaz.
- Enum `agency_access_level` (`full` | `commercial`) para `agency_clients.access_level`. `profiles` guarda también `email` (lo copia el trigger `handle_new_user`).
- `audit_log` no se edita ni se borra desde la interfaz; cada usuario escribe solo a su nombre.

Agregado el día 2 (migraciones `20261211170000` a `20261211171000`):

- `can_read(org, área)` decide la lectura de cada tabla de negocio por área:
  - `ops`: cualquier miembro y la agencia (`unit_types`, `units`, `tasks`, `housekeeping_logs`).
  - `business`: dueño, encargado, recepción, ventas y la agencia (huéspedes, conversaciones, reservas, ofertas, satisfacción, canales).
  - `marketing`: dueño, encargado, ventas y la agencia (pauta, email, motor de contacto, `ai_runs`, `outbox`). Recepción no.
  - `finance`: dueño, encargado, recepción y la agencia con acceso `full` (cuentas, pagos, caja, facturas, ficha de pasajeros).
  - `management`: dueño, encargado y la agencia con acceso `full` (`costs`, `budgets`, `kpi_daily`).
- `private.org_table(tabla, área, roles)` arma RLS, trigger de `updated_at` y políticas de cada tabla. Sin roles de escritura, la tabla solo la escriben webhooks y tareas (por ejemplo `reservations` y `reservation_units`: el día 7 se escriben solo con `reserve_inventory()`).
- Alcance por alojamiento (día 9): políticas restrictivas `<tabla>_property`. `my_property_ids()` para lo operativo y `my_property_ids_as(roles)` para plata, fichas y reservas: el rol vale en el alojamiento donde se dio.
- `housekeeping` y `maintenance` leen solo tareas de limpieza y mantenimiento, no escriben `tasks` ni `units` directo (lo hace el panel, que controla y deja registro) y no leen `audit_log`.
- Plata, cuentas, caja, fichas y cierres no se escriben desde el navegador: solo con funciones de base que ejecuta el servidor.
- `daily_closes`: un cierre por alojamiento y fecha, con el reporte en `report`; lo lee gerencia. `guest_file_trash`: archivos de fichas para borrar del depósito; sin acceso desde el navegador.
- `guest_registrations.document_number_encrypted` no tiene permiso de lectura para la interfaz (se lee el día 9 con una función que registra el acceso).
- `webhook_events` y `eval_runs` no tienen `org_id` ni políticas: solo los usa la clave secreta.
- `availability(property, check_in, check_out, channel?)`: por tipo y noche, unidades activas menos reservas activas (con y sin unidad asignada) menos bloqueos, con la marca `verified` según la fuente de verdad del alojamiento. Corre con los permisos de quien la llama.
- `store_secret(secreto, nombre, descripción)` y `read_secret(id)`: Vault, solo para el rol de servicio.
- `refresh_kpi_daily(property, desde, hasta)`: copia `analytics.v_kpi_daily` en `kpi_daily`. Solo rol de servicio.
- Triggers: `refresh_guest_value` (valor de vida = total de reservas confirmadas, alojadas o cerradas; estadías = reservas cerradas), `refresh_folio_balance` (saldo de la cuenta = suma de sus movimientos; los pagos van en negativo) y `sync_reservation_units_active`.
- Tiempo real activado en `conversations` y `messages`.
- Las vistas `analytics.*` usan `security_invoker`: cada usuario ve lo que le permiten las tablas. El esquema todavía no está expuesto en la API (se expone cuando un panel lo use) y el rol `copilot_ro` se creó el día 17 (ver Esquema `analytics`).
- Migraciones a fhos-dev: `npm run db:push` las aplica por la API de Supabase con `SUPABASE_ACCESS_TOKEN` (no usa la contraseña de la base).

Agregado el día 3 (migración `20261211180000_identidad_y_rastreo`):

- `tracking_refs`: un código `ref:XXXX` por visitante web (único por cliente). Guarda el visitante anónimo, UTM e IDs de clic. Se crea cuando alguien toca un botón de WhatsApp y se "reclama" (`guest_id`, `claimed_at`) cuando el primer mensaje trae el código. Solo lectura para el área business; se escribe con la clave secreta.
- `merge_guests(p_primary, p_secondary)`: une dos fichas del mismo cliente. Pasa todas las filas que apuntan a la secundaria (busca las claves foráneas en `pg_constraint`), completa datos faltantes, recalcula valor de vida y estadías, marca `merged_into` y escribe `guest.merge` en `audit_log`. Pueden usarla owner, manager, recepción, ventas y agency_admin.
- Índices `events (org_id, anonymous_id)` y `tracking_refs (org_id, anonymous_id)`.
- Identidad (`src/domain/identity/`): teléfonos argentinos siempre en formato celular de WhatsApp (`+549` + característica + número); el hash es SHA-256 del teléfono sin "+" o del email en minúsculas. Orden de peso: teléfono, wa_id, email, Instagram, IDs de clic, cookies, visitante anónimo. `resolveGuest` nunca une dos fichas existentes sola: devuelve `possibleDuplicates`.
- Configuración por alojamiento: `properties.settings.tracking_domains` (lista de dominios desde los que `/api/track` acepta eventos, con subdominios). El dominio propio de la app siempre está permitido.

## Enums

```
org_kind              agency | client | destination
member_role           owner | manager | reception | sales | housekeeping | maintenance | agency_admin | agency_analyst | destination_viewer
property_type         hotel | cabins | apart_hotel | boutique | hostel | other
availability_source   internal | channex | pxsol | ical_only
channel               whatsapp | instagram | webchat | email | phone
sender_type           guest | ai | human | system
bot_mode              off | shadow | copilot | autopilot
opportunity_stage     new | qualified | quoted | deposit_pending | confirmed | lost
reservation_status    tentative | confirmed | checked_in | checked_out | cancelled | no_show
booking_channel       direct_whatsapp | direct_web | direct_phone | direct_instagram | direct_email | booking | airbnb | expedia | despegar | google | agoda | hostelworld | agency | walk_in | other
payment_status        pending | approved | rejected | refunded | cancelled
confidence            verified | proxy | hypothesis        (en la interfaz: VERIFICADO, PROXY, HIPÓTESIS)
task_type             housekeeping | maintenance | request | incident | recovery | sales_followup | overbooking
task_status           open | in_progress | done | cancelled
offer_category        food | drinks | kids | spa | experience | upgrade | late_checkout | early_checkin | transfer | gift | other
offer_window          booking | pre_arrival_7d | pre_arrival_72h | pre_arrival_24h | arrival_day | first_evening | mid_stay | pre_checkout | post_stay
ad_platform           meta | google | tiktok
outbox_kind           meta_capi_web | meta_capi_messaging | google_click_conversion | google_enhanced_conversion | tiktok_event | ga4_event | whatsapp_message | email | channex_ari | meta_custom_audience
outbox_status         pending | sent | failed | dead | skipped
housekeeping_status   dirty | clean | inspected | out_of_service
contact_channel       whatsapp_session | email | whatsapp_invite | retargeting | whatsapp_template_marketing | whatsapp_template_utility
contact_purpose       marketing | relationship | service | recovery
invoice_type          A | B | C | NC_A | NC_B | NC_C
```

## Inventario, tarifas y políticas (PMS)

Detalle funcional en `docs/PMS.md`.

```
unit_types          id, org_id, property_id, name, description, max_adults, max_children, max_occupancy, beds jsonb,
                    amenities jsonb, photos text[], sort_order
units               id, org_id, property_id, unit_type_id, name, code unique (para el QR), floor, active bool,
                    housekeeping_status, notes
rate_plans          id, org_id, property_id, name, includes text, deposit_pct, cancellation_policy jsonb, refundable bool, active
rates               id, org_id, property_id, unit_type_id, rate_plan_id, date, price_cents, extra_adult_cents, extra_child_cents
                    unique (unit_type_id, rate_plan_id, date)
restrictions        id, org_id, property_id, unit_type_id, rate_plan_id null, channel booking_channel null, date,
                    min_nights, max_nights, closed bool, closed_to_arrival bool, closed_to_departure bool,
                    min_advance_days, max_advance_days
channel_adjustments id, org_id, property_id, channel booking_channel, adjustment_pct, active
payment_price_rules id, org_id, property_id, method (cash | transfer | debit | credit | mercadopago), adjustment_pct
price_matches       id, org_id, property_id, conversation_id, message_id (la captura), quote_id, unit_type_id, check_in, check_out,
                    outcome (matched | below_limit | no_fees | rule | mismatch | unreadable), normal_cents, booking_cents,
                    limit_cents, discount_cents (calculado), refundable, detail. Desde el panel solo se lee
policies            id, org_id, property_id, topic (children | pets | cancellation | checkin | checkout | deposit | smoking | parking | other),
                    text, structured jsonb (ej. {"min_age": 15}), unique (property_id, topic)
inventory_blocks    id, org_id, property_id, unit_type_id, unit_id null, starts_on date, ends_on date,
                    source (ical | pxsol | manual | maintenance | owner_use | channel_buffer | web_hold), channel booking_channel null,
                    reason, external_uid, feed_id, expires_at y quote_id (solo web_hold: fecha guardada mientras se paga; vencida no cuenta)
ical_feeds          id, org_id, property_id, unit_id null, unit_type_id, direction (import | export), url, export_token,
                    last_synced_at, last_error
knowledge_items     id, org_id, property_id, topic, title, content, updated_at   (base de conocimiento del vendedor)
ai_corrections      id, org_id, property_id, conversation_id, message_id, draft_text, final_text, kind (edited | rejected),
                    corrected_by, reason, prompt_version, reviewed_at   (borrador del bot contra la versión final de la persona)
bot_unknown_questions id, org_id, property_id, conversation_id, message_id, question, topic, status (open | answered | dismissed),
                    times_asked, knowledge_item_id null, answered_by, answered_at, last_asked_at   ("Lo que el bot no supo")
bot_suggestions     id, org_id, property_id, source (import_web | import_pdf | import_text | weekly_review), source_ref,
                    kind (knowledge | policy | instruction), topic, title, content, rationale, status (proposed | approved | rejected),
                    applied_ref, decided_by, decided_at   (borradores para aprobar punto por punto; nada se aplica solo)
```

Disponibilidad (función `availability(property_id, check_in, check_out, channel)`): por tipo de unidad y noche, unidades activas menos noches ocupadas en `reservation_units` menos reservas por tipo sin unidad asignada menos bloqueos (incluido el colchón del canal pedido). Devuelve también `verified` según `source_of_truth` y la antigüedad de la última sincronización (con Channex: verificada si el último envío fue correcto; con iCal: más de 30 minutos sin sincronizar = no verificada).

## Huéspedes e identidad

```
guests            id, org_id, first_name, last_name, display_name, email, phone_e164, country, city, language 'es',
                  birthday date, notes, segment, persona_id, tags text[], preferences jsonb,
                  has_children bool, children_ages int[], has_pets bool,
                  timezone, contact_pressure numeric, last_marketing_contact_at,
                  lifetime_value_cents, stays_count, first_seen_at, last_seen_at,
                  merged_into uuid null, is_demo bool
guest_identities  id, org_id, guest_id, kind (phone | email | wa_id | ig_user_id | anonymous_id | fbclid | gclid | ttclid | ctwa_clid | fbp | fbc | ga_client_id),
                  value, value_hash (sha256), first_seen_at, last_seen_at, unique (org_id, kind, value)
```

Los huéspedes pertenecen a cada cliente (`org_id`): cada hotel es dueño de sus datos. Un grafo entre hoteles de la cartera queda para la fase 2 y solo con consentimiento.

## Eventos

```
events  id, org_id, property_id, guest_id null, anonymous_id, name, occurred_at, source, channel,
        ad_platform, ad_account_id, campaign_id, adset_id, ad_id,
        utm jsonb, click_ids jsonb, value_cents, currency, confidence,
        dedup_key, properties jsonb
        unique (org_id, dedup_key); índices (org_id, occurred_at desc), (guest_id, occurred_at), (org_id, name, occurred_at)
```

Nombres estándar (no inventar otros sin agregarlos acá):

| Etapa | Eventos |
| --- | --- |
| Web | `page_view`, `booking_engine_view`, `booking_started`, `booking_abandoned`, `whatsapp_click`, `form_submit` |
| Conversación | `conversation_started`, `message_received`, `message_sent`, `audio_transcribed`, `handoff_requested`, `manager_notified`, `objection_logged`, `bot_unanswered` |
| Seguimiento de cotizaciones | `quote_followup_sent`, `quote_followup_cancelled`, `quote_expired` |
| Venta | `lead_qualified`, `quote_sent`, `payment_link_sent`, `deposit_paid`, `reservation_confirmed`, `reservation_modified`, `reservation_cancelled`, `ota_reservation_received`, `opportunity_lost` |
| Estadía | `pre_arrival_sent`, `checkin_online_completed`, `checked_in`, `request_created`, `task_completed`, `offer_shown`, `offer_accepted`, `order_placed`, `pulse_answered`, `folio_charge`, `invoice_issued`, `checked_out` |
| Post | `nps_answered`, `review_requested`, `review_posted`, `rebooked` |
| Contacto | `contact_scheduled`, `contact_rejected`, `email_sent`, `email_opened`, `email_clicked`, `email_bounced`, `email_unsubscribed` |
| Operación | `overbooking_alert`, `channel_sync_failed`, `cash_session_closed`, `daily_close_done` |
| Consentimiento | `opt_in_granted`, `opt_out` |

## Atribución

```
attributions  id, org_id, property_id, reservation_id, opportunity_id,
              model (ctwa | last_paid_click | first_touch | self_reported),
              ad_platform, campaign_id, adset_id, ad_id, utm jsonb, confidence, weight numeric default 1
              una sola por opportunity_id (o por reservation_id si entró sin consulta)
```

Orden de prioridad: `ctwa` con ctwa_clid (verified) > clic pago con ID de clic unido por identidad (verified) > UTM sin ID de clic (proxy) > respuesta "¿cómo nos conociste?" (proxy) > sin dato.

## Conversaciones

```
conversations  id, org_id, property_id, guest_id, channel, external_thread_id, status (open | snoozed | closed),
               assigned_user_id, bot_state (active | paused_by_human | handoff_requested), bot_mode_override,
               last_message_at, last_inbound_at, service_window_expires_at, free_entry_window_expires_at,
               referral jsonb (source_id, source_type, headline, ctwa_clid), summary, intent, sentiment, lead_score,
               extracted_at, extracted_message_id
messages       id, org_id, conversation_id, direction (in | out), sender_type, sender_user_id,
               body, media_type, media_path, transcript, external_id unique,
               status (queued | sent | delivered | read | failed), draft_status (proposed | approved | edited | rejected) null,
               ai_run_id, pricing_category (service | utility | marketing | free_entry | free_tier), cost_micros
message_templates id, org_id, property_id, name, language, category (marketing | utility), body, variables jsonb,
               meta_template_id, status (draft | pending | approved | rejected), key, examples jsonb, rejected_reason,
               submitted_at, last_synced_at. Solo escribe el servicio (el estado lo pone Meta); el panel lee.
```

## Ventas

```
opportunities  id, org_id, property_id, guest_id, conversation_id, stage, check_in, check_out, adults, children, children_ages int[],
               unit_type_id, occasion, estimated_value_cents, lead_score, lost_reason, owner_type (ai | human), owner_user_id,
               qualified_at, quoted_at, won_at, lost_at, objections text[], score_reasons jsonb, extracted_at
quotes         id, org_id, property_id, opportunity_id, guest_id, items jsonb, subtotal_cents, total_cents, deposit_cents, currency,
               valid_until, payment_options jsonb, availability_verified bool, status (draft | sent | accepted | expired | paid),
               created_by_type (ai | human | web), mp_order_id, payment_link, payment_link_expires_at, mp_past_order_ids text[], hold_count, paid_at, expired_at,
               language (es | en | pt), extras jsonb (reserva web, fuera de total_cents; with_deposit = se suma entero a deposit_cents), attribution jsonb (origen de la visita)
quote_followups id, org_id, property_id, quote_id, opportunity_id, conversation_id, guest_id, step (first | second | web_2h; 24h, 72h y 7d quedan solo en datos viejos), due_at,
               status (scheduled | sent | cancelled | skipped | failed), channel contact_channel, cancel_reason
               (guest_replied | paid | opted_out | quote_expired | lost | human_took_over | manual | replaced), skip_reason, body,
               message_id, contact_log_id, sent_at, is_demo; unique (quote_id, step)
```

## Reservas, cuenta, caja y facturación

```
reservations       id, org_id, property_id, guest_id, opportunity_id, quote_id, group_id null, unit_type_id, rate_plan_id,
                   check_in date, check_out date, nights int generated, adults, children, children_ages int[], status, channel,
                   external_ref, channex_booking_id unique null, ota_commission_pct numeric, room_revenue_cents,
                   extras_revenue_cents, total_cents, paid_cents, balance_cents generated, currency,
                   guest_token unique (para /g/), arrival_time, special_requests, cancelled_at, cancel_reason, is_demo
reservation_units  id, org_id, property_id, reservation_id, unit_id, stay daterange, active bool generated
                   (true si la reserva está en tentative, confirmed o checked_in)
reservation_groups id, org_id, property_id, name, contact_guest_id, notes
payments           id, org_id, property_id, reservation_id, quote_id, folio_id, cash_session_id null,
                   provider (mercadopago | transfer | cash | debit | credit | ota_collect | other),
                   provider_payment_id unique, amount_cents, currency, status, method_detail, fee_cents, paid_at, raw jsonb
folios             id, org_id, property_id, reservation_id, guest_id, kind (main | split), status (open | closed),
                   balance_cents generated
folio_items        id, org_id, folio_id, kind (room_night | extra | order | consumption | tax | adjustment | payment | refund),
                   description, quantity, unit_price_cents, amount_cents, posted_for date, source_ref, created_by, reason
cash_sessions      id, org_id, property_id, opened_by, opened_at, opening_cents, closed_by, closed_at,
                   expected jsonb (por medio), counted jsonb (por medio), difference_cents, notes
cash_movements     id, org_id, cash_session_id, kind (payment_in | refund_out | withdrawal | deposit | expense), method,
                   amount_cents, payment_id null, description
invoices           id, org_id, property_id, folio_id, reservation_id, invoice_type, point_of_sale int, number bigint,
                   customer_tax_id, customer_name, customer_tax_condition, net_cents, vat_cents, total_cents,
                   cae, cae_due_date, pdf_path, environment (homologation | production), status (draft | issued | failed),
                   related_invoice_id null, raw jsonb
guest_registrations id, org_id, property_id, reservation_id, guest_id, is_primary bool, first_name, last_name,
                   document_type, document_number_encrypted bytea, nationality, birth_date, address, vehicle_plate,
                   signature_path, document_photo_path, completed_via (online | front_desk), completed_at, retain_until date
housekeeping_logs  id, org_id, property_id, unit_id, from_status, to_status, user_id, at, notes
```

Candado contra la doble venta (va en la primera migración del día 7):

```sql
create extension if not exists btree_gist;
alter table reservation_units
  add constraint reservation_units_no_overlap
  exclude using gist (unit_id with =, stay with &&) where (active);
```

Funciones del candado (migraciones `20261215090000_candado_doble_venta.sql` y `20261215100000_bloqueo_por_candado.sql`), todas con `pg_advisory_xact_lock` por tipo de unidad y solo para la clave secreta:

- `reserve_inventory(property_id, unit_type_id, check_in, check_out, unit_id?, reservation jsonb)`: cuenta lo libre por noche (unidades activas menos reservas con y sin unidad asignada menos bloqueos) y recién ahí inserta la reserva y su unidad. Errores: `sin_lugar`, `unidad_ocupada`, `unidad_invalida`, `fechas_invalidas`, `tipo_invalido`.
- `move_reservation(reservation_id, check_in, check_out, unit_id?, unit_type_id?)`: cambia fechas, unidad o tipo pasando por el mismo chequeo (sin contarse a sí misma).
- `register_ota_overbooking(property_id, unit_type_id, check_in, check_out, reservation jsonb, existing_reservation_id?, notes?)`: solo para reservas de OTA que ya están vendidas afuera y chocan con el candado. Con el mismo bloqueo de tipos, confirma que no hay lugar (si hay, falla con `hay_lugar`), guarda la reserva confirmada sin unidad (o le saca la unidad a la existente si es una modificación) y crea la fila de `overbooking_alerts`, todo en la misma transacción. No toca `reserve_inventory` ni la exclusión por unidad: nunca hay dos reservas en la misma unidad y noche. Solo `service_role`. Devuelve `{reservation_id, alert_id, conflicting_reservation_id}`.
- `block_unit(unit_id, starts_on, ends_on, source, reason)`: bloqueo de mantenimiento, uso propio o manual con el mismo candado.
- `inventory_free()` y `unit_is_free()`: lectura, también para la interfaz.

En TypeScript se usan solo desde `src/domain/pms/inventory.ts` y `blocks.ts`, que además dejan registro en `audit_log` y encolan `channex_ari` en `outbox`.

Datos fiscales del alojamiento en `properties.settings.fiscal`: CUIT, razón social, condición frente al IVA, punto de venta, ambiente. El certificado de ARCA va en Vault.

## Channel manager

```
channel_connections id, org_id, property_id, provider (channex | ical | pxsol), external_property_id, status,
                    connected_at, certified bool, last_push_at, last_pull_at, last_error
channel_mappings    id, org_id, property_id, connection_id, local_kind (unit_type | rate_plan), local_id, external_id,
                    unit_type_id (solo rate_plan: en Channex cada plan cuelga de un tipo), meta jsonb (sell_mode, occupancies),
                    unique nulls not distinct (connection_id, local_kind, local_id, unit_type_id),
                    unique (connection_id, local_kind, external_id)
ari_sync_log        id, org_id, property_id, connection_id, kind (push_delta | push_full | booking_pull), date_from, date_to,
                    items int, status (ok | partial | failed), response jsonb, duration_ms, at
overbooking_alerts  id, org_id, property_id, reservation_id, conflicting_reservation_id, detected_at, resolution
                    (relocated | upgraded | cancelled_by_ota | walked | pending), resolved_by, resolved_at, notes
```

## Email marketing

```
email_domains    id, org_id, property_id, domain, resend_domain_id, spf_ok, dkim_ok, dmarc_ok, verified_at, from_name, from_email,
                 status (pending | verified | failed), records jsonb, last_checked_at, last_error. Lo escribe solo el sistema
email_templates  id, org_id, property_id, name, blocks jsonb, html_cache, version
segments         id, org_id, property_id, name, definition jsonb ({"reglas":[{"campo","valor"}]}; una regla que no se entiende da cero personas)
email_campaigns  id, org_id, property_id, name, goal, segment_id, template_id, subject, preview_text, content jsonb,
                 status (draft | approval | scheduled | sending | paused | sent | cancelled), scheduled_at, sent_at,
                 source (manual | gap_fill | reactivation), topic (offers | news | events), audience_size, paused_reason, is_demo
email_sends      id, org_id, property_id, campaign_id, guest_id, status (queued | sending | sent | simulated | rejected | cancelled | failed),
                 reason, contact_log_id, not_before, attempts, provider_id, y la hora de cada cosa (delivered_at, opened_at, clicked_at,
                 bounced_at, complained_at, unsubscribed_at). Un renglón por persona y campaña. El panel solo lee
email_preferences guest_id PK, org_id, monthly bool, muted_topics text[]
email_signups    id, org_id, property_id, email, first_name, status (pending | confirmed), text_shown, ip, confirmed_at
email_events     id, org_id, campaign_id null, send_id null, external_id unique, guest_id, message_id, kind (sent | delivered | opened | clicked | bounced | complained | unsubscribed),
                 url null, at, raw jsonb
```

Funciones: `segment_guests` y `segment_summary` (quiénes y cuántos), `email_block_reason` (por qué no se le puede escribir a alguien: sin email, dado de baja o sin permiso), `start_email_campaign` (arma la cola), `claim_email_sends` (entrega de a tandas y vuelve a controlar la baja en ese momento), `email_usage` y `email_campaign_stats`. La baja vale para la casilla, no solo para la ficha: si hay dos fichas con el mismo email, corta las dos. Desde el panel no se puede borrar una baja, un rebote ni una queja.

## Motor de contacto

Detalle funcional en `docs/MOTOR-CONTACTO.md`.

```
contact_policies  org_id, property_id, weekly_cap, monthly_cap, whatsapp_marketing_monthly_cap, send_from time, send_to time,
                  ev_threshold_multiplier numeric default 20, silences jsonb, channel_costs jsonb, approval_mode jsonb,
                  occupancy_target numeric default 0.70 (días de semana), weekend_occupancy_target numeric default 0.70
                  (noches de viernes y sábado), gap_horizon_days int default 30 (14 a 56), pressure_threshold default 6, accelerated_minutes_per_day int null
                  (modo acelerado: 1 a 1440), expected_margin_cents bigint null, margin_currency, probability_rules jsonb
gap_fill_proposals id, org_id, property_id, date_from, date_to, occupancy, target, weekday_occupancy, weekend_occupancy,
                  weekend_target, free_nights, season, lever,
                  segment_id, campaign_id (email_campaigns), status (proposed | approved | dismissed | expired),
                  decided_by, decided_at, is_demo. Único por (property_id, date_from, date_to). Escribe el servicio.
contact_log       id, org_id, property_id, guest_id, purpose contact_purpose, source, priority, requested_channels contact_channel[],
                  decision (scheduled | rejected | sent | cancelled), channel contact_channel null, reason, send_at,
                  expected_value_cents, cost_micros, dedup_key unique, outcome (delivered | opened | replied | booked | ignored | failed) null,
                  outcome_at, booking_id null
consents          id, org_id, guest_id, kind (marketing_whatsapp | marketing_email | retargeting | data_processing),
                  granted bool, source, text_shown, ip, at
suppressions      id, org_id, guest_id, channel, reason (unsubscribe | bounce | complaint | manual), at
contact_learning  org_id, property_id, segment, channel contact_channel, purpose contact_purpose, alpha numeric, beta numeric, updated_at
```

La presión de contacto se calcula en la vista `analytics.v_contact_pressure` (contactos de 7 y 30 días ponderados por canal, menos respuestas).

## Upsell y operaciones

```
offers             id, org_id, property_id, name, description, category, price_cents, cost_cents, image_path,
                   segments text[], windows offer_window[], daily_capacity, active, pay_at_property bool null (null = según categoría)
offer_impressions  id, org_id, property_id, offer_id, guest_id, reservation_id, window, segment, channel (whatsapp | guest_app | web | email), shown_on (una vez por día, momento y canal),
                   shown_at, accepted bool, accepted_at, revenue_cents
orders             id, org_id, property_id, reservation_id, guest_id, items jsonb, total_cents, status (requested | confirmed | delivered | cancelled),
                   payment (folio | mercadopago), offer_impression_id, client_ref (evita el pedido doble), service_date (para el cupo), payment_link, mp_order_id, paid_at
qr_access_attempts  intentos de apellido en el QR (sin guardar la IP, solo su huella). Solo el servidor
tasks              id, org_id, property_id, type, unit_id, reservation_id, title, details, priority (low | normal | high | urgent),
                   due_at, assigned_user_id, status, origin (guest_app | message | survey | staff | system), source_ref, completed_at, photo_path
```

## Automatizaciones

```
journeys      id, org_id, property_id, key (estadia | cumpleanos | aniversario), name, kind (reservation | birthday |
              stay_anniversary), trigger jsonb, steps jsonb, active
journey_runs  id, org_id, property_id, journey_id, guest_id, reservation_id, opportunity_id, run_key (único por viaje),
              started_at, accelerated_minutes, current_step, status (scheduled | running | done | cancelled | failed),
              next_run_at, cancel_reason, trigger_run_id, log jsonb (paso, enviado o salteado, canal, motivo, hora)

Funciones: occupancy_by_day(property, desde, hasta) (unidades activas y vendidas por día) y contact_panel(property,
desde) (resumen de la pantalla Contacto y viaje). Eventos nuevos: journey_step_sent y journey_step_skipped.
```

## Satisfacción

```
surveys           id, org_id, property_id, kind (pulse | post_stay | custom), questions jsonb
survey_responses  id, org_id, property_id, survey_id, guest_id, reservation_id, score, nps, answers jsonb
feedback_items    id, org_id, property_id, guest_id, reservation_id, unit_id, source (survey | conversation | review | staff), source_id,
                  aspect, sentiment smallint (-2 a 2), severity (low | medium | high), quote, journey_stage, segment
reviews           id, org_id, property_id, platform (google | booking | tripadvisor | airbnb), external_id, rating, text, author,
                  published_at, response, responded_at
feedback_notes    id, org_id, property_id, unit_id, reservation_id, guest_id, body, created_by, is_demo (lo que anota el equipo)
feedback_reads    id, org_id, property_id, source, source_id (único por origen), status (read | failed), attempts, items
                  (qué texto ya leyó la IA; hasta 3 intentos si la respuesta viene mal armada)

Una sola encuesta de salida por estadía (índice único). Funciones: pending_feedback, save_feedback y fail_feedback (solo el
servidor) y satisfaction_map(property, desde), que arma el mapa con los permisos de quien mira.
```

Aspectos (lista configurable por alojamiento, estos por defecto): `limpieza`, `descanso`, `desayuno`, `gastronomia`, `atencion`, `checkin`, `pileta_spa`, `wifi`, `ruido`, `ubicacion`, `precio_calidad`, `actividades_chicos`, `estado_unidad`, `comunicacion_previa`.

Etapas del viaje: `anuncio`, `primera_respuesta`, `cotizacion`, `pago`, `pre_llegada`, `llegada`, `estadia`, `salida`, `post_estadia`.

## Pauta

```
ad_accounts        id, org_id, property_id, platform, external_id, name, currency, timezone, token_secret_id (Vault), status, connected_at, last_synced_at, last_error
ad_campaigns       id, org_id, ad_account_id, platform, external_id, name, objective, status       unique (platform, external_id)
ad_sets            id, org_id, campaign_id, external_id, name, status, daily_budget_cents
ads                id, org_id, ad_set_id, external_id, name, status, creative_id, preview_url
ad_insights_daily  org_id, ad_account_id, platform, level (ad | adset | campaign), external_id, date,
                   spend_cents, impressions, reach, frequency, clicks, outbound_clicks, video_3s_views, video_thruplays,
                   conversations_started, platform_conversions, platform_conversion_value_cents, raw jsonb
                   PK (platform, level, external_id, date)
ad_reach_periods   org_id, ad_account_id, platform, level, external_id, days (7 | 30 | 90), until, impressions, reach
                   PK (platform, level, external_id, days). Alcance del período entero: no se puede sumar por día
retargeting_audiences  id, org_id, property_id, name, external_id, fingerprint, size, simulated, last_synced_at, last_error   unique (property_id, name)
retargeting_members    audience_id, guest_id, org_id, until   PK (audience_id, guest_id). Sin emails ni teléfonos
creatives          id, org_id, property_id, name, kind (video | image | carousel), asset_paths text[], hook, angle, persona_id,
                   copy_variants jsonb, brief jsonb, status (idea | approved | published | archived), meta_creative_id, performance jsonb,
                   format (reel | static | carousel), wa_message, source (upload | ai | platform), file_mime, file_bytes, created_by
                   Archivos en el bucket privado "creatives" (jpg, png, mp4 y mov, hasta 50 MB), carpeta org/alojamiento
ad_publications    id, org_id, property_id, creative_id, ad_set_id, ad_name, headline, body, wa_message, ad_code (único, 6 letras o números),
                   status (draft | uploading | processing | paused | active | failed | discarded), simulated, external_media_id,
                   external_creative_id, external_ad_id, error, claimed_at, created_by, created_by_email, approved_by, approved_by_email, approved_at
                   Activo exige quién aprobó y cuándo. Solo escribe el servidor
automation_rules   id, org_id, property_id, name, scope jsonb, condition jsonb, action (pause | scale_budget | alert), action_params jsonb,
                   cooldown_hours, mode (dry_run | live) default 'dry_run', active, created_by, live_by_email, live_at, last_run_at, last_run jsonb
                   El hotel crea y edita solo en dry_run; live lo pone Full House. Objetivos de costo en properties.settings.ad_targets
rule_runs          id, org_id, rule_id, target_external_id, target_name, target_level (ad | adset), evaluated_at, matched, action_taken, dry_run, details jsonb
```

## Integración y sistema

```
integrations     id, org_id, property_id, provider (whatsapp | instagram | mercadopago | channex | pxsol | ical | afipsdk | meta_ads | google_ads | tiktok_ads | ga4 | resend),
                 external_ids jsonb (ej. phone_number_id, waba_id, pixel_id), secret_id (Vault), status, last_check_at, last_error
webhook_events   id, provider, external_id, received_at, payload jsonb, processed_at, error   unique (provider, external_id)
outbox           id, org_id, property_id, kind outbox_kind, payload jsonb, dedup_key unique, status, attempts, next_attempt_at,
                 last_error, response jsonb, sent_at, simulated
                 funciones: claim_conversions (solo servidor), conversion_health, click_id_coverage (respetan RLS)
ai_runs          id, org_id, property_id, purpose, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens,
                 cost_micros, latency_ms, conversation_id, success, error
eval_runs        id, suite, prompt_version, cases_total, passed, scores jsonb, report_path
budgets          org_id, property_id, kind (ai | whatsapp | email), monthly_limit_cents, alert_pct default 80
```

## Finanzas e inteligencia

```
costs        id, org_id, property_id, category (fixed | variable | marketing | payroll | services | other), name, amount_cents, currency,
             period_month date, recurring bool
kpi_daily    property_id, date, units_available, units_sold, room_revenue_cents, extras_revenue_cents,
             adr_cents, occupancy numeric, revpar_cents, trevpar_cents, ad_spend_cents,
             direct_bookings, ota_bookings, commission_cents, commission_avoided_cents
             (tabla que llena una tarea nocturna; PK property_id + date)
personas     id, org_id, property_id, name, description, size, avg_value_cents, traits jsonb, best_offers jsonb, brief jsonb, generated_at
channel_commissions  property_id, channel (null = de referencia), pct, valid_from          comisión de contrato por portal
calendar_events      property_id, name, starts_on, ends_on                            eventos de la zona para las sugerencias
rate_suggestions     property_id, unit_type_id, date_from, date_to, pct, reasons jsonb, price_from_cents, price_to_cents,
                     status (proposed | approved | dismissed | expired), decided_by, decided_at
reports              property_id, period_from, period_to, facts jsonb, owner_text jsonb, technical_text jsonb,
                     written_by (ai | template), email_status, whatsapp_status, sent_at   unique (property_id, period_from)
alert_states         property_id, key, snoozed_until, notified_at                     avisos silenciados o ya mandados
copilot_questions    property_id, user_id, question, answer jsonb, queries jsonb       cada persona ve solo las suyas
```

Todas del área `management` (dueño, encargado y la agencia con acceso `full`) y por alojamiento. `rate_suggestions` y `reports` los escribe solo el servidor. `personas.cluster_key` identifica el grupo para rehacer la ficha sin duplicarla.

Funciones de lectura de los paneles: `revenue_panel(property, desde, hasta)`, `revenue_outlook(property)` y `rate_facts(property, días)`; sin permiso devuelven `sin_permiso`. Solo servidor: `copilot_query`, `persona_clusters`, `assign_personas`.

### Esquema `analytics` (solo lectura, para paneles y copiloto)

Vistas con una sola definición por métrica (`docs/METRICAS.md`), todas filtradas por `org_id`: `v_kpi_daily`, `v_channel_economics`, `v_ad_performance`, `v_funnel`, `v_response_times`, `v_offers_performance`, `v_satisfaction_by_aspect`, `v_cash_projection`, `v_pace`, `v_contact_pressure`, `v_campaign_results`, `v_occupancy_gaps`, `v_channel_sync_health`. El copiloto no lee estas vistas: tiene las suyas, `ask_*`, filtradas por el alojamiento elegido, y el rol `copilot_ro` solo puede leer esas.

## Datos de demostración

`supabase/seed/` genera un cliente ficticio "Complejo Sierras Demo" (14 cabañas en 3 tipos) con 6 meses de actividad: unos 400 huéspedes, 600 conversaciones (con mensajes realistas en castellano rioplatense), 180 reservas por distintos canales (directas y de OTAs vía Channex simulado), pagos, cuentas, cajas cerradas, facturas de homologación, 3 campañas de email con sus eventos, un registro del motor de contacto con decisiones y rechazos, 2 campañas de Meta con 8 anuncios e insights diarios, encuestas, feedback por aspecto, pedidos y ofertas. Todo con `is_demo = true`. Estos números son inventados para mostrar el producto y la interfaz lo dice.

## Cambios del día 4 (bandeja)

Migración `20261212090000_bandeja_whatsapp.sql`:

- `conversations.last_outbound_at` y `conversations.awaiting_reply` (columna calculada: el último mensaje es del huésped). Índice para el filtro "Sin responder".
- `messages.meta` (jsonb): código ref, tipo de archivo, error del canal.
- Disparador `messages_touch_conversation`: cada mensaje entrante actualiza `last_inbound_at` y la ventana de 24 horas; cada saliente enviado (no borrador) actualiza `last_outbound_at`.
- Espacio de archivos `media` (privado, 25 MB): la primera carpeta es el `org_id` y lo lee quien tiene acceso al área comercial de esa organización.
- Función `response_times(property, desde)`: tiempos de respuesta por franja horaria (madrugada, mañana, tarde, noche en la hora del alojamiento), canal y quién respondió.
- Chat web: canal `webchat`, `external_thread_id` = visitante anónimo. El consentimiento de datos se guarda con `source = 'chat_web'`.

## Cambios del día 19 (blindaje)

Migraciones `20261228090000` a `20261228093000`:

- **Permisos por alojamiento en la base.** Cada tabla con `property_id` tiene una política restrictiva `<tabla>_property`: quien está limitado a un alojamiento no lee ni escribe los otros de su empresa. Las filas sin alojamiento de `outbox`, `journey_runs`, `events`, `ai_runs` y `email_events` tampoco las ve. Lo mismo para los archivos de `media` y `creatives`. Huéspedes y consentimientos se comparten en toda la empresa a propósito.
- **Permisos rápidos.** Las políticas usan `org_id in (select readable_orgs('área'))` y `orgs_with_role(roles)`, que se resuelven una vez por consulta. **Una tabla nueva sigue este patrón**, no `can_read(org_id, ...)` por fila.
- **`anon` no tiene permisos** sobre ninguna tabla ni los recibe en tablas nuevas. Las rutas públicas leen desde el servidor.
- **Equipo.** Solo quien cumple `can_manage_team(org)` (dueño de toda la empresa o `agency_admin`) escribe en `memberships`, y el alojamiento tiene que ser de esa empresa. `profiles.email` es único, se copia de Auth cuando cambia y nadie lo puede editar: una persona solo cambia su nombre y su teléfono.
- **Datos del huésped (Ley 25.326).** `erase_guest(p_guest)` borra o vuelve anónimo todo lo personal y completa `guests.erased_at`. Quedan las reservas y los importes sin nombre, y las facturas y fichas de pasajeros hasta que vence su plazo legal. Errores: `sin_permiso`, `estadia_abierta`, `ya_borrado`, `no_existe`. `guest_file_trash.bucket` indica de qué depósito se borra el archivo.
- `audit_log`: acciones nuevas `guest_exported`, `guest_erased`, `member_added`, `member_role_changed`, `member_removed` y `bot_braked`.
