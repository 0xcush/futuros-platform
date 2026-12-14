import { expect, test } from "bun:test";
import { boxMoneyReady, parseVastInstances, parseVastUser } from "./vast-status.js";

test("credit is spendable even when balance is 0", () => {
  const s = parseVastUser({ credit: 200, balance: 0, can_pay: true, ssh_key: "ssh-ed25519 AAAA", has_rented: false });
  expect(s.spendable).toBe(200);
  expect(s.hasSshKey).toBe(true);
  expect(boxMoneyReady(s)).toBe(true);
});

test("v1 instances payload yields ssh and disk", () => {
  const rows = parseVastInstances({
    instances: [{ id: 48581428, label: "h2h-box", actual_status: "running", ssh_host: "ssh9.vast.ai", ssh_port: 21428, disk_util: 62, dph_total: 4.45 }],
  });
  expect(rows).toEqual([
    { id: 48581428, label: "h2h-box", actualStatus: "running", sshHost: "ssh9.vast.ai", sshPort: 21428, diskUtilGb: 62, dphTotal: 4.45 },
  ]);
});

test("funded credit without an SSH key is not box-ready", () => {
  const s = parseVastUser({ credit: 200, balance: 0, can_pay: true, ssh_key: null, has_rented: false });
  expect(s.spendable).toBe(200);
  expect(s.hasSshKey).toBe(false);
  expect(boxMoneyReady(s)).toBe(false);
});
