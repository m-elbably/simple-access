import { describe, expect, it } from "vitest";
import Ajv from "ajv";
import {
    isValidRole,
    MAX_ACTIONS,
    MAX_ATTRIBUTES,
    MAX_RESOURCES,
} from "../../src/validation";
import { SimpleAccess, MemoryAdapter, ErrorEx, Permission } from "../../src";
import { roleSchema } from "../reference/roleSchema";

const ajvIsValid = new Ajv().compile(roleSchema);
const agree = (role: unknown) => {
    const expected = ajvIsValid(role);
    expect(isValidRole(role), JSON.stringify(role)?.slice(0, 300)).to.equal(
        expected
    );
    return expected;
};

const validRole = (): any => ({
    name: "r",
    resources: [
        {
            name: "doc",
            actions: [
                {
                    name: "read",
                    attributes: ["*", "!secret"],
                    scope: { owner: true },
                },
            ],
        },
        { name: "file", actions: ["*"] },
    ],
});

describe("Role validator equivalence with the JSON schema (ajv)", () => {
    const n = (count: number, f: (i: number) => any) =>
        Array.from({ length: count }, (_, i) => f(i));
    const act = (attributes: any = ["x"], extra: object = {}) => ({
        name: "a",
        attributes,
        ...extra,
    });
    const roleWith = (actions: any) => ({
        name: "r",
        resources: [{ name: "doc", actions }],
    });
    const inherited = Object.create({ inherited: 1 });
    inherited.name = "r";
    inherited.resources = [];
    const inheritedName = Object.create({ name: "r" });
    inheritedName.resources = [];

    const cases: Array<[string, unknown]> = [
        ["valid role", validRole()],
        ["no resources", { name: "r", resources: [] }],
        ["empty name", { name: "", resources: [] }],
        ["null", null],
        ["undefined", undefined],
        ["string", "role"],
        ["array", []],
        ["number", 1],
        ["missing name", { resources: [] }],
        ["missing resources", { name: "r" }],
        ["undefined name value", { name: undefined, resources: [] }],
        ["non-string name", { name: 1, resources: [] }],
        ["extra role key", { name: "r", resources: [], x: 1 }],
        ["resources not array", { name: "r", resources: {} }],
        [
            "resources max",
            {
                name: "r",
                resources: n(MAX_RESOURCES, (i) => ({
                    name: `r${i}`,
                    actions: ["*"],
                })),
            },
        ],
        [
            "resources max + 1",
            {
                name: "r",
                resources: n(MAX_RESOURCES + 1, (i) => ({
                    name: `r${i}`,
                    actions: ["*"],
                })),
            },
        ],
        [
            "duplicate resources",
            {
                name: "r",
                resources: [
                    { name: "d", actions: ["*"] },
                    { name: "d", actions: ["*"] },
                ],
            },
        ],
        ["resource null", { name: "r", resources: [null] }],
        ["resource array", { name: "r", resources: [[]] }],
        [
            "resource extra key",
            { name: "r", resources: [{ name: "d", actions: ["*"], x: 1 }] },
        ],
        ["resource missing actions", { name: "r", resources: [{ name: "d" }] }],
        [
            "resource non-string name",
            { name: "r", resources: [{ name: 1, actions: ["*"] }] },
        ],
        [
            "sparse resources",
            // oxlint-disable-next-line no-sparse-arrays -- deliberate hole
            { name: "r", resources: [, { name: "d", actions: ["*"] }] },
        ],
        ["actions empty", roleWith([])],
        ["actions string", roleWith("*")],
        ["actions ['*', '*']", roleWith(["*", "*"])],
        ["actions ['x']", roleWith(["x"])],
        ["actions [null]", roleWith([null])],
        ["actions '*' + object", roleWith(["*", act()])],
        [
            "actions max",
            roleWith(n(MAX_ACTIONS, (i) => act(["x"], { name: `a${i}` }))),
        ],
        ["actions max + 1", roleWith(n(MAX_ACTIONS + 1, () => act()))],
        ["duplicate actions", roleWith([act(), act()])],
        ["action extra key", roleWith([act(["x"], { x: 1 })])],
        ["action missing attributes", roleWith([{ name: "a" }])],
        ["action missing name", roleWith([{ attributes: ["x"] }])],
        ["action non-string name", roleWith([{ name: 2, attributes: ["x"] }])],
        ["attributes empty", roleWith([act([])])],
        ["attributes duplicate", roleWith([act(["x", "x"])])],
        ["attributes non-string", roleWith([act(["x", 1])])],
        ["attributes null item", roleWith([act([null])])],
        ["attributes object", roleWith([act({})])],
        ["attributes max", roleWith([act(n(MAX_ATTRIBUTES, (i) => `a${i}`))])],
        [
            "attributes max + 1",
            roleWith([act(n(MAX_ATTRIBUTES + 1, (i) => `a${i}`))]),
        ],
        ["scope object", roleWith([act(["x"], { scope: { a: { b: [1] } } })])],
        ["scope empty", roleWith([act(["x"], { scope: {} })])],
        ["scope null", roleWith([act(["x"], { scope: null })])],
        ["scope array", roleWith([act(["x"], { scope: [] })])],
        ["scope string", roleWith([act(["x"], { scope: "s" })])],
        ["scope undefined", roleWith([act(["x"], { scope: undefined })])],
        [
            "prototype-less role",
            Object.assign(Object.create(null), { name: "r", resources: [] }),
        ],
        ["inherited enumerable extra key", inherited],
        ["inherited required key", inheritedName],
        [
            "__proto__ own key",
            JSON.parse('{"name":"r","resources":[],"__proto__":{"x":1}}'),
        ],
        ["Date as role", new Date()],
    ];

    cases.forEach(([label, role]) => {
        it(`agrees on: ${label}`, () => {
            agree(role);
        });
    });

    it("agrees on 20,000 random mutations of valid roles", () => {
        // Deterministic PRNG (mulberry32) so failures are reproducible
        let seed = 0x5eed;
        const rand = () => {
            seed = (seed + 0x6d2b79f5) | 0;
            let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
        const pick = <T>(xs: T[]): T => xs[Math.floor(rand() * xs.length)];
        const junk = () =>
            pick<unknown>([
                undefined,
                null,
                0,
                1,
                "",
                "*",
                "x",
                "!x",
                true,
                [],
                ["*"],
                ["x"],
                ["x", "x"],
                {},
                { a: 1 },
            ]);

        // Collect every [container, key] slot of a value so mutations can hit any depth
        const slots = (v: any, out: Array<[any, string | number]> = []) => {
            if (v !== null && typeof v === "object") {
                Object.keys(v).forEach((k) => {
                    out.push([v, Array.isArray(v) ? Number(k) : k]);
                    slots(v[k], out);
                });
            }
            return out;
        };

        const mutate = (role: any) => {
            const all = slots(role);
            if (all.length === 0) return;
            const [obj, key] = pick(all);
            switch (pick(["replace", "delete", "extra", "dup", "grow"])) {
                case "replace":
                    obj[key] = junk();
                    break;
                case "delete":
                    if (Array.isArray(obj)) obj.splice(key as number, 1);
                    else delete obj[key];
                    break;
                case "extra":
                    if (!Array.isArray(obj))
                        obj[pick(["x", "scope", "name", "actions"])] = junk();
                    break;
                case "dup":
                    if (Array.isArray(obj)) obj.push(obj[key as number]);
                    break;
                default:
                    if (Array.isArray(obj))
                        obj.push(
                            ...Array.from(
                                { length: pick([1, 63, 64, 70]) },
                                junk
                            )
                        );
            }
        };

        let valid = 0;
        for (let i = 0; i < 20000; i += 1) {
            const role = validRole();
            const mutations = 1 + Math.floor(rand() * 3);
            for (let m = 0; m < mutations; m += 1) mutate(role);
            if (agree(role)) valid += 1;
        }
        // Make sure the fuzzer explores both outcomes
        expect(valid).to.be.above(500);
        expect(20000 - valid).to.be.above(5000);
    });
});

describe("Validation before permission evaluation", () => {
    it("validates the current role after construction and replacement", () => {
        const role: any = validRole();
        const adapter = new MemoryAdapter<any>([role]);
        const acl = new SimpleAccess<any, any>(adapter);
        expect((acl.can("r", "read", "doc") as Permission).granted).to.equal(
            true
        );
        role.extra = true;
        expect(() => acl.can("r", "read", "doc")).to.throw(ErrorEx);
        adapter.setRoles([{ name: "r" } as any]);
        expect(() => acl.can("r", "read", "doc")).to.throw(ErrorEx);
    });

    it("still validates roles from custom adapters on every call", () => {
        const role: any = validRole();
        const acl = new SimpleAccess<any, any>({
            name: "custom",
            getRolesByName: () => [role],
        } as any);
        expect((acl.can("r", "read", "doc") as Permission).granted).to.equal(
            true
        );
        role.extra = true;
        expect(() => acl.can("r", "read", "doc")).to.throw(
            ErrorEx,
            "Invalid role object schema"
        );
    });

    it("subclasses overriding validateRole still run on every call", () => {
        let calls = 0;
        class Strict extends SimpleAccess<any, any> {
            protected validateRole(role: any): void {
                calls += 1;
                super.validateRole(role);
            }
        }
        const acl = new Strict(new MemoryAdapter<any>([validRole()]));
        acl.can("r", "read", "doc");
        acl.can("r", "read", "doc");
        expect(calls).to.equal(2);
    });
});
