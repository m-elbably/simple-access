import {
    Tuple,
    Role,
    ErrorEx,
    Action,
    CanReturnType,
    TypeOfClassMethodReturn,
} from "./types";
import { BaseAdapter } from "./adapters";
import { Utils } from "./core";
import { PermissionOptions, Permission } from "./types";
import { assertValidRole } from "./validation";

const ALL = "*";
const hasOwn = (obj: object, key: string): boolean =>
    Object.prototype.hasOwnProperty.call(obj, key);

const setScopeKey = (scope: Tuple, key: PropertyKey, value: unknown): void => {
    if (key in scope && !Object.prototype.hasOwnProperty.call(scope, key)) {
        Object.defineProperty(scope, key, {
            value,
            enumerable: true,
            configurable: true,
            writable: true,
        });
    } else {
        scope[key as keyof Tuple] = value;
    }
};

const copyScope = (
    source: Tuple,
    target: Tuple = {},
    copies?: WeakMap<object, Tuple>,
    enumerableKeys?: string[]
): Tuple => {
    copies?.set(source, target);
    const keys = enumerableKeys ?? Reflect.ownKeys(source);
    for (const key of keys) {
        if (
            !enumerableKeys &&
            !Object.prototype.propertyIsEnumerable.call(source, key)
        ) {
            continue;
        }
        const value = source[key as keyof Tuple];
        let result = value;
        if (value != null && typeof value === "object") {
            if (!copies) copies = new WeakMap([[source, target]]);
            result = copies.get(value) ?? value;
            if (result === value) {
                const proto = Object.getPrototypeOf(value);
                if (Array.isArray(value)) {
                    const array: unknown[] = [];
                    array.length = value.length;
                    result = copyScope(value, array, copies);
                } else if (proto === Object.prototype || proto === null) {
                    result = copyScope(value, {}, copies);
                }
            }
        }
        setScopeKey(target, key, result);
    }
    return target;
};

/**
 * SimpleAccess Adapter Class
 * @class
 * @typeParam T - Type of Adapter
 */
export class SimpleAccess<
    R extends [string, string, string],
    T extends BaseAdapter<R, any>,
> {
    constructor(private readonly _adapter: T) {
        if (this._adapter == null) {
            throw new ErrorEx(
                ErrorEx.VALIDATION_ERROR,
                "Adapter must be provided to retrieve roles"
            );
        }
    }

    /**
     * Validate role object schema
     * @param {Role} role Role object
     * @returns {void}
     * @protected
     */
    protected validateRole(role: Role<R>): void {
        assertValidRole(role);
    }

    /**
     * Validate roles returned by the adapter
     * @param {Array<Role>} roles Roles array
     * @returns {void}
     * @protected
     */
    protected validatedAdapterRoles(roles: Array<Role<R>>): void {
        if (roles == null || !Array.isArray(roles)) {
            throw new ErrorEx(
                ErrorEx.VALIDATION_ERROR,
                `Invalid roles array, returned by adapter`
            );
        }
    }

    /**
     * Build hash table from one or more roles, merging resources and actions
     * @param {Array<Role>} roles Roles array
     * @returns {{[p: string]: Tuple}} Object with merged resources, including internal data like attributes
     * @private
     */
    private getResources(roles: Array<Role<R>>): {
        [k: string]: any;
    } {
        const resources: { [k: string]: any } = Object.create(null);

        for (const role of roles) {
            for (const resource of role.resources) {
                let cachedResource = resources[resource.name];
                if (cachedResource === ALL) continue;
                if (
                    resource.actions.length === 1 &&
                    resource.actions[0] === ALL
                ) {
                    resources[resource.name] = ALL;
                    continue;
                }
                if (cachedResource == null) {
                    cachedResource = resources[resource.name] =
                        Object.create(null);
                }

                for (const action of resource.actions) {
                    const aObj = action as Action<R[2]>;
                    const attributes = aObj.attributes ?? [];
                    const scope = aObj.scope;
                    const cached: Action<R[2]> = cachedResource[aObj.name];

                    if (cached == null) {
                        cachedResource[aObj.name] = {
                            name: aObj.name,
                            attributes: [...attributes],
                            scope: scope ? copyScope(scope) : {},
                        };
                        continue;
                    }

                    const cachedAttributes = cached.attributes;
                    if (
                        cachedAttributes.length !== 1 ||
                        cachedAttributes[0] !== ALL
                    ) {
                        if (attributes.length === 1 && attributes[0] === ALL) {
                            cached.attributes = [ALL];
                        } else if (
                            attributes[0] === ALL &&
                            cachedAttributes[0] === ALL
                        ) {
                            const shared = [ALL];
                            for (const attribute of attributes) {
                                if (
                                    attribute != null &&
                                    attribute.startsWith("!") &&
                                    cachedAttributes.includes(attribute) &&
                                    !shared.includes(attribute)
                                ) {
                                    shared.push(attribute);
                                }
                            }
                            cached.attributes = shared;
                        } else {
                            const combined = [
                                ...new Set([
                                    ...attributes,
                                    ...cachedAttributes,
                                ]),
                            ];
                            cached.attributes =
                                attributes[0] === ALL ||
                                cachedAttributes[0] === ALL
                                    ? [
                                          ALL,
                                          ...combined.filter(
                                              (a) =>
                                                  a != null && a.startsWith("!")
                                          ),
                                      ]
                                    : combined.filter(
                                          (a) => a != null && !a.startsWith("!")
                                      );
                        }
                    }

                    if (Object.keys(cached.scope).length > 0) {
                        const keys = scope ? Object.keys(scope) : [];
                        if (keys.length === 0) {
                            cached.scope = {};
                        } else {
                            copyScope(scope, cached.scope, undefined, keys);
                        }
                    }
                }
            }
        }

        return resources;
    }

    get adapter(): T {
        return this._adapter;
    }

    /**
     * Build permission
     * @param {Array<string> | string} role
     * @param {string} action
     * @param {string} resource
     * @param {Array<Role>} roles Roles array
     * @returns {PermissionOptions}
     * @private
     *
     */
    private getPermission(
        roleNames: Array<R[0]>,
        action: R[2],
        resource: R[1],
        roles: Array<Role<R>>
    ): Permission {
        const pInfo: PermissionOptions = {
            granted: false,
            access: { roles: roleNames, action, resource },
            grants: {},
            attributes: [],
            scope: {},
        };

        // Preserve adapter order because later grants can override scope keys.
        const requested = new Map<string, number>();
        for (const name of roleNames) {
            requested.set(name, (requested.get(name) ?? 0) + 1);
        }
        const matchedRoles: Array<Role<R>> = [];
        for (const returnedRole of roles) {
            const name = returnedRole?.name;
            const remaining = requested.get(name);
            if (remaining === undefined) continue;
            if (remaining === 0) {
                throw new ErrorEx(
                    ErrorEx.VALIDATION_ERROR,
                    `Adapter returned too many roles named "${name}"`
                );
            }
            matchedRoles.push(returnedRole);
            requested.set(name, remaining - 1);
        }
        const found = new Set(matchedRoles.map(({ name }) => name));
        const missing = [...requested.keys()].filter(
            (name) => !found.has(name)
        );
        if (missing.length > 0) {
            throw new ErrorEx(
                ErrorEx.VALIDATION_ERROR,
                `Role(s) [${missing.toString()}] does not exist`
            );
        }
        // Validate roles schema
        matchedRoles.forEach((r) => this.validateRole(r));

        // Merge roles resource, actions, attributes and scope (if possible)
        const resources = this.getResources(matchedRoles);
        pInfo.grants = resources;

        // Validate resource & ability, then update permission
        if (hasOwn(resources, resource)) {
            if (resources[resource] === ALL) {
                // If subject has access to all actions within the resource
                pInfo.attributes = [ALL];
                pInfo.scope = {};
                pInfo.granted = true;
            } else if (hasOwn(resources[resource], action)) {
                // If subject has access specific actions within the resource
                const { attributes, scope } = resources[resource][action];
                pInfo.attributes = attributes;
                pInfo.scope = scope;
                pInfo.granted = true;
            }
        }

        return new Permission(pInfo);
    }

    /**
     * Check the ability of accessing a resource through one or more roles (assigned to subject)
     * and the ability of executing specific action on this resource
     * @method
     * @param {Array<string> | string} role One or more roles
     * @param {Array<string> | string} action Action name (Like "create")
     * @param {string} resource Resource name (Like "order")
     * @returns {Permission | Promise<Permission>}
     */
    can(
        role: Array<R[0]> | R[0],
        action: R[2],
        resource: R[1]
    ): CanReturnType<R, TypeOfClassMethodReturn<T, "getRolesByName">> {
        const roleNames = Array.isArray(role) ? [...role] : [role];

        roleNames.forEach((r) => {
            if (r == null) {
                throw new ErrorEx(
                    ErrorEx.VALIDATION_ERROR,
                    `One or more roles are not valid`
                );
            }
        });

        // Get roles by their names
        const roles = this._adapter.getRolesByName([...roleNames]);

        const isThenable =
            roles != null &&
            (typeof roles === "object" || typeof roles === "function") &&
            "then" in roles &&
            typeof roles.then === "function";

        if (isThenable) {
            return Promise.resolve(roles).then((rolesArray: Array<Role<R>>) => {
                // Validate that all roles are available in roles list
                this.validatedAdapterRoles(rolesArray);
                return this.getPermission(
                    roleNames,
                    action,
                    resource,
                    rolesArray
                );
            }) as CanReturnType<
                R,
                TypeOfClassMethodReturn<T, "getRolesByName">
            >;
        }

        // Validate that all roles are available in roles list
        this.validatedAdapterRoles(roles);

        return this.getPermission(
            roleNames,
            action,
            resource,
            roles
        ) as CanReturnType<R, TypeOfClassMethodReturn<T, "getRolesByName">>;
    }

    /**
     * Filter data based on fields within current permission
     * @param permission
     * @param {Tuple} data
     * @returns {any}
     */
    filter(permission: Permission, data: Tuple): any {
        return Utils.filter(permission, data);
    }
}
