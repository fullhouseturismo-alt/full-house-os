// Filtro de consultas del copiloto y armado de la respuesta, sin llamar a la IA ni a la base.
import { VIEW_LABEL, VIEW_NAMES } from "@/ai/copilot/views";
import { describe, expect, it } from "vitest";
import { guardSql } from "@/ai/copilot/sql-guard";

const ok = (sql: string) => expect(guardSql(sql)).toEqual({ ok: true, sql });
const no = (sql: string) => expect(guardSql(sql).ok, sql).toBe(false);

describe("filtro de consultas del copiloto", () => {
  it("deja pasar consultas normales de lectura", () => {
    ok(
      "select channel, sum(net) as neto from analytics.ask_channels where arrival_month = date '2026-10-01' group by channel order by neto desc",
    );
    ok(
      'with x as (select segment, sum(extras) e, sum(stays) s from analytics.ask_extras_by_segment group by 1), y as (select * from x) select segment, round(e / nullif(s, 0)) as "Gasto por estadía" from y order by 2 desc',
    );
    ok(
      "select extract(dow from arrival) as dia, count(*) filter (where channel in ('booking', 'airbnb')) from analytics.ask_reservations r left join analytics.ask_months m on m.month = date_trunc('month', r.arrival)::date group by 1",
    );
    ok(
      "select percentile_cont(0.5) within group (order by seconds) from analytics.ask_response_times",
    );
    expect(guardSql(" select 1 from analytics.ask_cash ; ").ok).toBe(true);
  });

  it.each([
    "select * from public.guests",
    "select * from guests",
    "select * from analytics.v_months",
    'select * from "public"."guests"',
    'select * from analytics.ask_cash, public."guests"',
    "select set_config('app.property_id', 'x', true) from analytics.ask_cash",
    "select current_setting('app.property_id') from analytics.ask_cash",
    'select "set_config"(1) from analytics.ask_cash',
    "select U&\"set\\005fconfig\"('a','b',true) from analytics.ask_cash",
    "select query_to_xml('select 1', true, true, '') from analytics.ask_cash",
    "select pg_sleep(10) from analytics.ask_cash",
    "select 1 from analytics.ask_cash; delete from x",
    "select 1 from analytics.ask_cash -- nada",
    "select 1 /* x */ from analytics.ask_cash",
    "select $$a$$ from analytics.ask_cash",
    "with x as (delete from analytics.ask_cash returning 1) select 1 from x",
    "select * into x from analytics.ask_cash",
    "update analytics.ask_cash set a = 1",
    "select 1",
    "select (select 1 from pg_roles) from analytics.ask_cash",
    "select * from analytics.ask_cash join auth.users on true",
    "select 'a from analytics.ask_cash",
    "",
  ])("corta %s", (sql) => no(sql));
});

it("cada fuente tiene su nombre para mostrar", () => {
  expect(Object.keys(VIEW_LABEL).sort()).toEqual([...VIEW_NAMES].sort());
});
