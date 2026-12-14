import { test, expect } from "bun:test";
import { parseOutreachRoster, rosterForToken, rosterPersonProperties } from "./roster";

const TOKEN = "550e8400-e29b-41d4-a716-446655440000";

test("parses a roster object keyed by opaque token", () => {
  const map = parseOutreachRoster(
    JSON.stringify({
      [TOKEN]: { name: "Ada Lovelace", institution: "Universidad de Chile", campaign: "gtm-aug", internal: false },
      short: { name: "drop" },
      "ada@example.com": { name: "nope" },
    }),
  );
  expect(map.size).toBe(1);
  expect(map.get(TOKEN)).toEqual({
    name: "Ada Lovelace",
    institution: "Universidad de Chile",
    campaign: "gtm-aug",
  });
});

test("email on the roster is a person property, never accepted as a key", () => {
  const map = parseOutreachRoster(
    JSON.stringify({
      [TOKEN]: { email: "ada@example.com", name: "Ada" },
      "ada@example.com": { name: "wrong" },
    }),
  );
  expect(map.get(TOKEN)?.email).toBe("ada@example.com");
  expect(map.has("ada@example.com")).toBe(false);
});

test("internal:true is the only boolean that sticks", () => {
  expect(rosterForToken(TOKEN, { OUTREACH_ROSTER: JSON.stringify({ [TOKEN]: { internal: true } }) })).toEqual({
    internal: true,
  });
  const props = rosterPersonProperties(TOKEN, { internal: true });
  expect(props.internal).toBe(true);
  expect(props.$internal_or_test_user).toBe(true);
});

test("person props always include outreach_token + hop_mint; distinct_id stays the token", () => {
  const props = rosterPersonProperties(TOKEN, { name: "Ada", institution: "UC", email: "ada@example.com" });
  expect(props.outreach_token).toBe(TOKEN);
  expect(props.identify_reason).toBe("hop_mint");
  expect(props.name).toBe("Ada");
  expect(props.institution).toBe("UC");
  expect(props.email).toBe("ada@example.com");
  expect(JSON.stringify(props)).not.toContain("distinct");
});

test("empty / broken env is an empty map, not a throw", () => {
  expect(parseOutreachRoster(undefined).size).toBe(0);
  expect(parseOutreachRoster("not-json").size).toBe(0);
  expect(parseOutreachRoster("[]").size).toBe(0);
});
