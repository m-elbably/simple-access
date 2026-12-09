import { describe, expect, it } from "vitest";
import { MemoryAdapter, Role, SimpleAccess } from "../../src";

type Def = [string, string, string];

describe("Performance", { timeout: 10000 }, () => {
    const big = (name: string, nRes: number, nAct: number): Role<Def> => ({
        name,
        resources: Array.from({ length: nRes }, (_, i) => ({
            name: `r${i}`,
            actions: Array.from({ length: nAct }, (__, j) => ({
                name: `a${j}`,
                attributes: ["*", `!x${j}`],
                scope: { owner: true },
            })),
        })),
    });

    it("handles max-size roles (1024 resources x 64 actions) quickly", () => {
        // Regression: Validation must avoid deep comparisons between differently named resources.
        const acl = new SimpleAccess<Def, MemoryAdapter<Def>>(
            new MemoryAdapter<Def>([big("a", 1024, 64), big("b", 1024, 64)])
        );
        const start = Date.now();
        for (let i = 0; i < 10; i += 1) acl.can(["a", "b"], "a1", "r1");
        expect(Date.now() - start).to.be.below(2000);
    });

    it("1000 checks on realistic roles (200 resources x 10 actions) stay fast", () => {
        // Regression: Ajv schema was recompiled on every call (~5ms each)
        const acl = new SimpleAccess<Def, MemoryAdapter<Def>>(
            new MemoryAdapter<Def>([big("a", 200, 10), big("b", 200, 10)])
        );
        const start = Date.now();
        for (let i = 0; i < 1000; i += 1) acl.can(["a", "b"], "a1", "r1");
        expect(Date.now() - start).to.be.below(2000);
    });
});
