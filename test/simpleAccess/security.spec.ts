import { describe, expect, it } from "vitest";
import { ErrorEx, SimpleAccess, MemoryAdapter } from "../../src";

const roles: any = [
    {
        name: "a",
        resources: [
            {
                name: "doc",
                actions: [
                    { name: "read", attributes: ["*", "!secret", "!internal"] },
                ],
            },
        ],
    },
    {
        name: "b",
        resources: [
            {
                name: "doc",
                actions: [{ name: "read", attributes: ["secret"] }],
            },
        ],
    },
];

describe("Security regressions", () => {
    it("ErrorEx.VALIDATION_ERROR has a runtime value", () => {
        expect(ErrorEx.VALIDATION_ERROR).to.equal("VALIDATION_ERROR");
    });

    it("MemoryAdapter does not resolve Object.prototype keys as roles", () => {
        const adapter = new MemoryAdapter<any>(roles);
        expect(
            adapter.getRolesByName(["__proto__", "constructor", "toString"])
        ).to.deep.equal([]);
    });

    it("ignores roles the adapter returns but were not requested", () => {
        const acl = new SimpleAccess<any, any>({
            name: "rogue",
            getRolesByName: () => [roles[0]],
        } as any);
        expect(() => acl.can("nobody", "read", "doc")).to.throw(/nobody/);
    });

    it("accepts duplicate role names from adapters that return each role once", () => {
        const acl = new SimpleAccess<any, any>({
            name: "db",
            getRolesByName: (ns: string[]) =>
                roles.filter((r: any) => ns.includes(r.name)),
        } as any);
        expect((acl.can(["a", "a"], "read", "doc") as any).granted).to.equal(
            true
        );
    });

    it("retains existing wildcard exclusions when another role lists the field", () => {
        const acl = new SimpleAccess<any, any>(new MemoryAdapter<any>(roles));
        expect(
            (acl.can(["a", "b"], "read", "doc") as any).attributes
        ).to.deep.equal(["*", "!secret", "!internal"]);
        expect(
            (acl.can(["b", "a"], "read", "doc") as any).attributes
        ).to.deep.equal(["*", "!secret", "!internal"]);
    });
});
