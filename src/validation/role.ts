/**
 * Hand-written role validator, equivalent to the JSON schema in
 * test/reference/roleSchema.ts (see test/simpleAccess/validation.spec.ts).
 * Runtime validation does not generate code.
 */

import equal from "fast-deep-equal";
import { ErrorEx } from "../types/common";

export const MAX_RESOURCES = 1024;
export const MAX_ACTIONS = 64;
export const MAX_ATTRIBUTES = 64;

const isObject = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);

// Same semantics as JSON schema `additionalProperties: false` (ajv iterates for..in)
const onlyKeys = (obj: object, a: string, b: string, c?: string): boolean => {
    for (const key in obj) {
        if (key !== a && key !== b && key !== c) return false;
    }
    return true;
};

const hasNoDuplicates = (items: Array<Record<string, unknown>>): boolean => {
    try {
        for (let i = items.length - 1; i > 0; i -= 1) {
            for (let j = i - 1; j >= 0; j -= 1) {
                if (equal(items[i], items[j])) return false;
            }
        }
    } catch {
        // An uncomparable policy cannot pass the uniqueness check.
        return false;
    }
    return true;
};

const hasUniqueObjects = (items: Array<Record<string, unknown>>): boolean => {
    if (items.length < 2) return true;

    // Ordinary objects with different enumerable names cannot be deeply equal.
    const byName: Record<
        string,
        Record<string, unknown> | Array<Record<string, unknown>>
    > = Object.create(null);
    const repeated: Array<Array<Record<string, unknown>>> = [];
    for (const item of items) {
        if (
            item.valueOf !== Object.prototype.valueOf ||
            item.toString !== Object.prototype.toString ||
            item.constructor === RegExp ||
            !Object.prototype.propertyIsEnumerable.call(item, "name")
        ) {
            return hasNoDuplicates(items);
        }
        const key = item.name as string;
        const group = byName[key];
        if (group === undefined) {
            byName[key] = item;
        } else if (Array.isArray(group)) {
            group.push(item);
        } else {
            const pair = [group, item];
            repeated.push(pair);
            byName[key] = pair;
        }
    }
    return repeated.every(hasNoDuplicates);
};

const isValidAttributes = (attributes: unknown): boolean => {
    if (
        !Array.isArray(attributes) ||
        attributes.length < 1 ||
        attributes.length > MAX_ATTRIBUTES
    ) {
        return false;
    }
    // ponytail: O(n²) uniqueness, fine for n <= MAX_ATTRIBUTES (64) and faster than a Set for small n
    for (let i = 0; i < attributes.length; i += 1) {
        if (typeof attributes[i] !== "string") return false;
        for (let j = 0; j < i; j += 1) {
            if (attributes[j] === attributes[i]) return false;
        }
    }
    return true;
};

const isValidAction = (action: unknown): boolean =>
    isObject(action) &&
    onlyKeys(action, "name", "attributes", "scope") &&
    typeof action.name === "string" &&
    isValidAttributes(action.attributes) &&
    (action.scope === undefined || isObject(action.scope));

const isValidActions = (actions: unknown): boolean => {
    if (!Array.isArray(actions) || actions.length < 1) return false;
    // Wildcard form: exactly ["*"]
    if (actions.length === 1 && actions[0] === "*") return true;
    if (actions.length > MAX_ACTIONS) return false;
    for (let i = 0; i < actions.length; i += 1) {
        if (!isValidAction(actions[i])) return false;
    }
    return hasUniqueObjects(actions);
};

const isValidResource = (resource: unknown): boolean =>
    isObject(resource) &&
    onlyKeys(resource, "name", "actions") &&
    typeof resource.name === "string" &&
    isValidActions(resource.actions);

export const isValidRole = (role: unknown): boolean => {
    if (
        !isObject(role) ||
        !onlyKeys(role, "name", "resources") ||
        typeof role.name !== "string" ||
        !Array.isArray(role.resources) ||
        role.resources.length > MAX_RESOURCES
    ) {
        return false;
    }
    for (let i = 0; i < role.resources.length; i += 1) {
        if (!isValidResource(role.resources[i])) return false;
    }
    return hasUniqueObjects(role.resources);
};

/** Throws VALIDATION_ERROR unless `role` matches the role schema */
export const assertValidRole = (role: unknown): void => {
    if (!isValidRole(role)) {
        const name = (role as any)?.name;
        throw new ErrorEx(
            ErrorEx.VALIDATION_ERROR,
            `Invalid role object schema${name ? `, Role name: "${name}"\n` : ""}`
        );
    }
};
