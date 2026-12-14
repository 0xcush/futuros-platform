/** Read-only Vast.ai account check. Never creates or destroys an instance. */

export interface VastStatus {
  credit: number;
  balance: number;
  spendable: number;
  canPay: boolean;
  hasSshKey: boolean;
  hasRented: boolean;
}

export function parseVastUser(user: Record<string, unknown>): VastStatus {
  const credit = Number(user.credit ?? 0);
  const balance = Number(user.balance ?? 0);
  return {
    credit: Number.isFinite(credit) ? credit : 0,
    balance: Number.isFinite(balance) ? balance : 0,
    spendable: Math.max(credit, balance),
    canPay: user.can_pay === true,
    hasSshKey: typeof user.ssh_key === "string" && user.ssh_key.trim().length > 0,
    hasRented: user.has_rented === true,
  };
}

export function boxMoneyReady(s: VastStatus, needUsd = 70): boolean {
  return s.canPay && s.spendable >= needUsd && s.hasSshKey;
}

/** v0 `GET /instances/` is 410 Gone. Instance list is v1. */
export interface VastInstanceRow {
  id: number;
  label: string;
  actualStatus: string;
  sshHost: string;
  sshPort: number;
  diskUtilGb: number;
  dphTotal: number;
}

export function parseVastInstances(payload: Record<string, unknown>): VastInstanceRow[] {
  const raw = payload.instances;
  if (!Array.isArray(raw)) return [];
  return raw.map((row) => {
    const i = row as Record<string, unknown>;
    return {
      id: Number(i.id ?? 0),
      label: String(i.label ?? ""),
      actualStatus: String(i.actual_status ?? ""),
      sshHost: String(i.ssh_host ?? ""),
      sshPort: Number(i.ssh_port ?? 0),
      diskUtilGb: Number(i.disk_util ?? 0),
      dphTotal: Number(i.dph_total ?? 0),
    };
  });
}

async function main(): Promise<void> {
  const key = process.env.VAST_API_KEY;
  if (!key) {
    console.log(JSON.stringify({ ok: false, error: "VAST_API_KEY unset" }));
    process.exit(1);
  }
  const res = await fetch("https://console.vast.ai/api/v0/users/current/", {
    headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
  });
  if (!res.ok) {
    console.log(JSON.stringify({ ok: false, error: `HTTP ${res.status}` }));
    process.exit(1);
  }
  const status = parseVastUser((await res.json()) as Record<string, unknown>);
  const instRes = await fetch("https://console.vast.ai/api/v1/instances/?limit=25", {
    headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
  });
  const instances = instRes.ok
    ? parseVastInstances((await instRes.json()) as Record<string, unknown>)
    : [];
  console.log(
    JSON.stringify({
      ok: true,
      ...status,
      boxMoneyReady: boxMoneyReady(status),
      instances,
      note: "credit is spendable when billing_creditonly; instance list is v1 (v0 list is 410); this command never rents",
    }),
  );
}

if (import.meta.main) await main();
