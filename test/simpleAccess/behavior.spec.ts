import { describe, expect, it } from "vitest";
import {
    SimpleAccess,
    MemoryAdapter,
    BaseAdapter,
    ErrorEx,
    Permission,
    Role,
} from "../../src";

type Def = [string, string, string];
type AnyRole = Role<Def>;

const action = (name: string, attributes: string[], scope?: object) =>
    scope ? { name, attributes, scope } : { name, attributes };
const role = (name: string, resources: any[]): AnyRole => ({ name, resources });
const res = (name: string, actions: any) => ({ name, actions });

// Sync access helper: MemoryAdapter is sync, so can() returns a Permission
const can = (
    roles: AnyRole[],
    names: string | string[],
    act: string,
    resource: string
) =>
    new SimpleAccess<Def, MemoryAdapter<Def>>(
        new MemoryAdapter<Def>(roles)
    ).can(names, act, resource) as Permission;

class AsyncAdapter extends BaseAdapter<Def, Promise<AnyRole[]>> {
    constructor(private readonly fn: (names: string[]) => Promise<AnyRole[]>) {
        super("AsyncAdapter");
    }

    getRolesByName(names: string[]): Promise<AnyRole[]> {
        return this.fn(names);
    }
}

const rejection = (p: Promise<unknown>) =>
    p.then(
        (): unknown => null,
        (e: unknown) => e
    );

describe("Attribute merging across roles", () => {
    const merged = (a: string[], b: string[]) =>
        can(
            [
                role("a", [res("doc", [action("read", a)])]),
                role("b", [res("doc", [action("read", b)])]),
            ],
            ["a", "b"],
            "read",
            "doc"
        ).attributes;

    it("unions plain attribute lists", () => {
        expect(merged(["x", "y"], ["y", "z"])).to.have.members(["x", "y", "z"]);
    });

    it("drops meaningless negations from plain lists", () => {
        expect(merged(["x", "!y"], ["z"])).to.have.members(["x", "z"]);
    });

    it("exact ['*'] on either side wins", () => {
        expect(merged(["*"], ["x"])).to.deep.equal(["*"]);
        expect(merged(["x"], ["*"])).to.deep.equal(["*"]);
        expect(merged(["*", "!s"], ["*"])).to.deep.equal(["*"]);
    });

    it("two '*' lists keep only shared exclusions", () => {
        expect(merged(["*", "!a", "!b"], ["*", "!b", "!c"])).to.deep.equal([
            "*",
            "!b",
        ]);
    });

    it("unions exclusions from wildcard and plain attribute lists", () => {
        expect(merged(["*", "!a"], ["a", "!b"])).to.deep.equal([
            "*",
            "!b",
            "!a",
        ]);
        expect(merged(["a", "!b"], ["*", "!a"])).to.deep.equal([
            "*",
            "!a",
            "!b",
        ]);
    });

    it("is order independent", () => {
        const a = ["*", "!secret", "!internal"];
        const b = ["secret", "name"];
        expect(merged(a, b)).to.deep.equal(merged(b, a));
    });

    it("merges three roles", () => {
        const p = can(
            [
                role("a", [res("doc", [action("read", ["x"])])]),
                role("b", [res("doc", [action("read", ["y"])])]),
                role("c", [res("doc", [action("read", ["*", "!z"])])]),
            ],
            ["a", "b", "c"],
            "read",
            "doc"
        );
        expect(p.attributes).to.deep.equal(["*", "!z"]);
    });
});

describe("Resource / action merging", () => {
    const specific = role("s", [res("doc", [action("read", ["x"])])]);
    const wildcard = role("w", [res("doc", ["*"])]);

    it("wildcard actions win regardless of role order", () => {
        for (const names of [
            ["s", "w"],
            ["w", "s"],
        ]) {
            const p = can([specific, wildcard], names, "delete", "doc");
            expect(p.granted).to.equal(true);
            expect(p.attributes).to.deep.equal(["*"]);
            expect(p.grants.doc).to.equal("*");
        }
    });

    it("unions actions from different roles", () => {
        const roles = [
            role("a", [res("doc", [action("read", ["x"])])]),
            role("b", [res("doc", [action("update", ["y"])])]),
        ];
        expect(can(roles, ["a", "b"], "read", "doc").granted).to.equal(true);
        expect(
            can(roles, ["a", "b"], "update", "doc").attributes
        ).to.deep.equal(["y"]);
        expect(can(roles, ["a"], "update", "doc").granted).to.equal(false);
    });

    it("merges distinct grant entries with the same resource and action names", () => {
        const r = role("d", [
            res("doc", [action("read", ["x"]), action("read", ["y"])]),
            res("doc", [action("read", ["z"])]),
        ]);
        expect(can([r], "d", "read", "doc").attributes).to.have.members([
            "x",
            "y",
            "z",
        ]);
    });

    it("can([]) grants nothing", () => {
        const p = can([specific], [], "read", "doc");
        expect(p.granted).to.equal(false);
        expect(p.grants).to.deep.equal({});
    });

    it("does not treat inherited names as resources or actions", () => {
        const p = can([specific], "s", "read", "toString");
        expect(p.granted).to.equal(false);
        expect(can([specific], "s", "hasOwnProperty", "doc").granted).to.equal(
            false
        );
    });
});

describe("Scope merging and isolation", () => {
    it("empty scope on any role wins (most permissive)", () => {
        for (const order of [
            ["a", "b"],
            ["b", "a"],
        ]) {
            const p = can(
                [
                    role("a", [
                        res("doc", [action("read", ["*"], { owner: true })]),
                    ]),
                    role("b", [res("doc", [action("read", ["*"])])]),
                ],
                order,
                "read",
                "doc"
            );
            expect(p.scope).to.deep.equal({});
        }
    });

    it("merges scope keys when both roles are scoped", () => {
        const p = can(
            [
                role("a", [
                    res("doc", [action("read", ["*"], { owner: true })]),
                ]),
                role("b", [res("doc", [action("read", ["*"], { team: "x" })])]),
            ],
            ["a", "b"],
            "read",
            "doc"
        );
        expect(p.scope).to.deep.equal({ owner: true, team: "x" });
    });

    it("applies overlapping scopes in the adapter's order", () => {
        const west = role("a", [
            res("doc", [action("read", ["title"], { region: "west" })]),
        ]);
        const east = role("b", [
            res("doc", [action("read", ["title"], { region: "east" })]),
        ]);
        const acl = new SimpleAccess<Def, BaseAdapter<Def, AnyRole[]>>({
            name: "custom",
            getRolesByName: () => [east, west],
        } as BaseAdapter<Def, AnyRole[]>);
        expect(acl.can(["a", "b"], "read", "doc").scope).to.deep.equal({
            region: "west",
        });
    });

    it("copies the own fields of a scope supplied as a class instance", () => {
        class Scope {
            region = "west";
        }
        const original = new Scope();
        const first = role("a", [
            res("doc", [action("read", ["*"], original)]),
        ]);
        const last = role("b", [
            res("doc", [action("read", ["*"], { region: "east" })]),
        ]);
        const permission = can([first, last], ["a", "b"], "read", "doc");
        expect(permission.scope).to.deep.equal({ region: "east" });
        expect(original.region).to.equal("west");
    });

    it("mutating permission.scope (deeply) never alters the stored role", () => {
        const r = role("a", [
            res("doc", [action("read", ["*"], { filter: { tags: ["t"] } })]),
        ]);
        const p = can([r], "a", "read", "doc");
        p.scope.filter.tags.push("hacked");
        p.scope.filter.extra = 1;
        expect(r.resources[0].actions[0]).to.deep.equal(
            action("read", ["*"], { filter: { tags: ["t"] } })
        );
        expect(can([r], "a", "read", "doc").scope).to.deep.equal({
            filter: { tags: ["t"] },
        });
    });

    it("keeps non-plain scope values (Date, class instances) by reference", () => {
        class ObjectId {
            constructor(public id: string) {}
        }
        const owner = new ObjectId("1");
        const since = new Date(0);
        const p = can(
            [
                role("a", [
                    res("doc", [action("read", ["*"], { owner, since })]),
                ]),
            ],
            "a",
            "read",
            "doc"
        );
        expect(p.scope.owner).to.equal(owner);
        expect(p.scope.owner).to.be.instanceOf(ObjectId);
        expect(p.scope.since).to.equal(since);
    });

    it("a '__proto__' scope key stays a plain own key", () => {
        const scope = JSON.parse('{"__proto__":{"polluted":1}}');
        const p = can(
            [role("a", [res("doc", [action("read", ["*"], scope)])])],
            "a",
            "read",
            "doc"
        );
        expect(({} as any).polluted).to.equal(undefined);
        expect(Object.getPrototypeOf(p.scope)).to.equal(Object.prototype);
    });

    it("mutating permission.attributes never alters the stored role", () => {
        const r = role("a", [res("doc", [action("read", ["x"])])]);
        can([r], "a", "read", "doc").attributes.push("y");
        expect((r.resources[0].actions[0] as any).attributes).to.deep.equal([
            "x",
        ]);
    });
});

describe("Permission grants", () => {
    const roles = [
        role("a", [res("doc", [action("read", ["x"])]), res("file", ["*"])]),
        role("b", [res("doc", [action("read", ["y"])])]),
    ];

    it("contains every merged resource, not only the requested one", () => {
        const p = can(roles, ["a", "b"], "read", "doc");
        expect(Object.keys(p.grants)).to.have.members(["doc", "file"]);
        expect(p.grants.doc.read.attributes).to.have.members(["x", "y"]);
    });

    it("shares the selected grant and preserves the snapshot in serialization", () => {
        const selected = action("read", ["title"], { region: "west" });
        const p = can(
            [role("a", [res("doc", [selected])])],
            "a",
            "read",
            "doc"
        );
        selected.attributes[0] = "summary";
        expect(
            JSON.parse(JSON.stringify(p))._grants.doc.read.attributes
        ).to.deep.equal(["title"]);
        expect(p.grants.doc.read.attributes).to.equal(p.attributes);
        expect(p.grants.doc.read.scope).to.equal(p.scope);
    });

    it("Permission accepts a plain grants object and has safe defaults", () => {
        const p = new Permission({
            granted: false,
            access: { roles: [], action: "a", resource: "r" },
        });
        expect(p.grants).to.deep.equal({});
        expect(p.attributes).to.deep.equal([]);
        expect(p.scope).to.deep.equal({});
        const g = { doc: "*" };
        expect(
            new Permission({
                granted: true,
                access: { roles: [], action: "a", resource: "r" },
                grants: g,
            }).grants
        ).to.equal(g);
    });
});

describe("Role schema validation", () => {
    const expectInvalid = (r: any) =>
        expect(() => can([r], r.name, "read", "doc"))
            .to.throw(ErrorEx, "Invalid role object schema")
            .with.property("name", "VALIDATION_ERROR");

    it("rejects empty attributes", () =>
        expectInvalid(role("a", [res("doc", [action("read", [])])])));
    it("rejects duplicate attributes", () =>
        expectInvalid(role("a", [res("doc", [action("read", ["x", "x"])])])));
    it("rejects unknown properties", () => {
        expectInvalid({ ...role("a", []), extra: 1 });
        expectInvalid(role("a", [{ ...res("doc", ["*"]), extra: 1 }]));
        expectInvalid(
            role("a", [res("doc", [{ ...action("read", ["x"]), extra: 1 }])])
        );
    });
    it("rejects '*' mixed with other actions", () =>
        expectInvalid(role("a", [res("doc", ["*", action("read", ["x"])])])));
    it("rejects empty actions", () =>
        expectInvalid(role("a", [res("doc", [])])));
    it("rejects non-string names", () =>
        expectInvalid({ name: "a", resources: [res(1 as any, ["*"])] }));
    it("rejects more than 1024 resources", () =>
        expectInvalid(
            role(
                "a",
                Array.from({ length: 1025 }, (_, i) => res(`r${i}`, ["*"]))
            )
        ));
    it("rejects more than 64 actions", () =>
        expectInvalid(
            role("a", [
                res(
                    "doc",
                    Array.from({ length: 65 }, (_, i) => action(`a${i}`, ["x"]))
                ),
            ])
        ));
    it("rejects non-object scope", () =>
        expectInvalid(
            role("a", [res("doc", [action("read", ["x"], "s" as any)])])
        ));
});

describe("Adapter contract", () => {
    const a = role("a", [res("doc", [action("read", ["x"])])]);
    const b = role("b", [res("doc", [action("read", ["y"])])]);

    it("ignores roles the adapter returns but were not requested", () => {
        const acl = new SimpleAccess<Def, any>({
            name: "x",
            getRolesByName: () => [a, b],
        } as any);
        expect(
            (acl.can("a", "read", "doc") as Permission).attributes
        ).to.deep.equal(["x"]);
    });

    it("ignores null entries returned by the adapter", () => {
        const acl = new SimpleAccess<Def, any>({
            name: "x",
            getRolesByName: () => [null, a],
        } as any);
        expect((acl.can("a", "read", "doc") as Permission).granted).to.equal(
            true
        );
    });

    it("passes the requested names to the adapter with their original multiplicity", () => {
        let received: string[] = [];
        const acl = new SimpleAccess<Def, any>({
            name: "x",
            getRolesByName: (names: string[]) => {
                received = names;
                return [a];
            },
        } as any);
        acl.can(["a", "a", "a"], "read", "doc");
        expect(received).to.deep.equal(["a", "a", "a"]);
    });

    it("throws when a sync adapter returns a non-array", () => {
        const acl = new SimpleAccess<Def, any>({
            name: "x",
            getRolesByName: (): any => ({}),
        } as any);
        expect(() => acl.can("a", "read", "doc")).to.throw(
            ErrorEx,
            "Invalid roles array"
        );
    });

    it("throws when a sync adapter returns null", () => {
        const acl = new SimpleAccess<Def, any>({
            name: "x",
            getRolesByName: (): any => null,
        } as any);
        expect(() => acl.can("a", "read", "doc")).to.throw(
            ErrorEx,
            "Invalid roles array"
        );
    });

    it("names every missing role in the error", () => {
        expect(() => can([a], ["a", "x", "y"], "read", "doc")).to.throw(
            ErrorEx,
            "x,y"
        );
    });

    it("resolves async adapters", async () => {
        const acl = new SimpleAccess(new AsyncAdapter(async () => [a, b]));
        const p = await acl.can(["a", "b"], "read", "doc");
        expect(p.attributes).to.have.members(["x", "y"]);
    });

    it("rejects with VALIDATION_ERROR for missing roles from async adapters", async () => {
        const acl = new SimpleAccess(new AsyncAdapter(async () => [a]));
        const e = await rejection(acl.can(["a", "ghost"], "read", "doc"));
        expect(e)
            .to.be.instanceOf(ErrorEx)
            .with.property("message")
            .that.contains("ghost");
    });

    it("propagates adapter rejections unchanged", async () => {
        const boom = new Error("db down");
        const acl = new SimpleAccess(
            new AsyncAdapter(() => Promise.reject(boom))
        );
        expect(await rejection(acl.can("a", "read", "doc"))).to.equal(boom);
    });
});

describe("MemoryAdapter", () => {
    const a = role("a", [res("doc", ["*"])]);
    const b = role("b", [res("doc", ["*"])]);

    it("setRoles replaces previous roles", () => {
        const adapter = new MemoryAdapter<Def>([a]);
        adapter.setRoles([b]);
        expect(adapter.getRolesByName(["a", "b"])).to.deep.equal([b]);
        expect(adapter.getRoles()).to.deep.equal([b]);
    });

    it("rejects empty or invalid roles arrays", () => {
        for (const v of [[], null, undefined, {}]) {
            expect(() => new MemoryAdapter<Def>(v as any)).to.throw(ErrorEx);
        }
    });

    it("supports a role literally named '__proto__'", () => {
        const proto = role("__proto__", [res("doc", ["*"])]);
        const adapter = new MemoryAdapter<Def>([proto, a]);
        expect(adapter.getRolesByName(["__proto__"])).to.deep.equal([proto]);
        expect(
            adapter.getRolesByName(["toString", "hasOwnProperty"])
        ).to.deep.equal([]);
    });

    it("keeps adapter name", () => {
        expect(new MemoryAdapter<Def>([a]).name).to.equal("MemoryAdapter");
    });
});

describe("Filtering through permissions", () => {
    const r = role("a", [
        res("doc", [action("read", ["*", "!secret", "!meta.internal"])]),
    ]);

    it("filters objects and arrays", () => {
        const acl = new SimpleAccess<Def, MemoryAdapter<Def>>(
            new MemoryAdapter<Def>([r])
        );
        const p = acl.can("a", "read", "doc") as Permission;
        const doc = { id: 1, secret: "s", meta: { internal: 1, public: 2 } };
        expect(p.filter(doc)).to.deep.equal({ id: 1, meta: { public: 2 } });
        expect(acl.filter(p, [doc, doc])).to.deep.equal([
            { id: 1, meta: { public: 2 } },
            { id: 1, meta: { public: 2 } },
        ]);
    });

    it("does not leak data through prototype keys", () => {
        const p = can([r], "a", "read", "doc");
        const out = p.filter(JSON.parse('{"__proto__":{"polluted":1},"id":1}'));
        expect(out).to.deep.equal({ id: 1 });
        expect(({} as any).polluted).to.equal(undefined);
    });
});

describe("Errors", () => {
    it("ErrorEx is an Error with a stable name", () => {
        const e = new ErrorEx(ErrorEx.VALIDATION_ERROR, "m");
        expect(e).to.be.instanceOf(Error);
        expect(e.name).to.equal("VALIDATION_ERROR");
        expect(e.message).to.equal("m");
    });
});
