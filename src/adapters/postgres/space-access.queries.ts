/** Types generated for queries found in "src/adapters/postgres/space-access.sql" */
import { PreparedQuery } from '@pgtyped/runtime';

export type stringArray = (string)[];

/** 'AccessOfSpace' parameters type */
export interface IAccessOfSpaceParams {
  space: string;
}

/** 'AccessOfSpace' return type */
export interface IAccessOfSpaceResult {
  email: string;
  kind: string | null;
  prototype_id: string | null;
}

/** 'AccessOfSpace' query type */
export interface IAccessOfSpaceQuery {
  params: IAccessOfSpaceParams;
  result: IAccessOfSpaceResult;
}

const accessOfSpaceIR: any = {"usedParamSet":{"space":true},"params":[{"name":"space","required":true,"transform":{"type":"scalar"},"locs":[{"a":314,"b":320},{"a":399,"b":405},{"a":506,"b":512}]}],"statement":"-- One statement, so that the three parts are read from the same state. The\n-- database cannot tell that the email of a UNION is never null: each of the\n-- three columns it comes from is NOT NULL, which the \"!\" states.\nSELECT 'owner' AS kind, owner_email AS \"email!\", NULL AS prototype_id\nFROM spaces WHERE slug = :space!\nUNION ALL\nSELECT 'viewer', email, NULL FROM space_viewers WHERE space_slug = :space!\nUNION ALL\nSELECT 'prototype-viewer', email, prototype_id\nFROM prototype_viewers WHERE space_slug = :space!"};

/**
 * Query generated from SQL:
 * ```
 * -- One statement, so that the three parts are read from the same state. The
 * -- database cannot tell that the email of a UNION is never null: each of the
 * -- three columns it comes from is NOT NULL, which the "!" states.
 * SELECT 'owner' AS kind, owner_email AS "email!", NULL AS prototype_id
 * FROM spaces WHERE slug = :space!
 * UNION ALL
 * SELECT 'viewer', email, NULL FROM space_viewers WHERE space_slug = :space!
 * UNION ALL
 * SELECT 'prototype-viewer', email, prototype_id
 * FROM prototype_viewers WHERE space_slug = :space!
 * ```
 */
export const accessOfSpace = new PreparedQuery<IAccessOfSpaceParams,IAccessOfSpaceResult>(accessOfSpaceIR);


/** 'LockSpace' parameters type */
export interface ILockSpaceParams {
  space: string;
}

/** 'LockSpace' return type */
export type ILockSpaceResult = void;

/** 'LockSpace' query type */
export interface ILockSpaceQuery {
  params: ILockSpaceParams;
  result: ILockSpaceResult;
}

const lockSpaceIR: any = {"usedParamSet":{"space":true},"params":[{"name":"space","required":true,"transform":{"type":"scalar"},"locs":[{"a":171,"b":177}]}],"statement":"-- Holds the space until the transaction ends, so that another update of the\n-- same space waits here and then reads what this one stored.\nSELECT FROM spaces WHERE slug = :space! FOR NO KEY UPDATE"};

/**
 * Query generated from SQL:
 * ```
 * -- Holds the space until the transaction ends, so that another update of the
 * -- same space waits here and then reads what this one stored.
 * SELECT FROM spaces WHERE slug = :space! FOR NO KEY UPDATE
 * ```
 */
export const lockSpace = new PreparedQuery<ILockSpaceParams,ILockSpaceResult>(lockSpaceIR);


/** 'SetOwner' parameters type */
export interface ISetOwnerParams {
  owner: string;
  space: string;
}

/** 'SetOwner' return type */
export type ISetOwnerResult = void;

/** 'SetOwner' query type */
export interface ISetOwnerQuery {
  params: ISetOwnerParams;
  result: ISetOwnerResult;
}

const setOwnerIR: any = {"usedParamSet":{"owner":true,"space":true},"params":[{"name":"owner","required":true,"transform":{"type":"scalar"},"locs":[{"a":32,"b":38}]},{"name":"space","required":true,"transform":{"type":"scalar"},"locs":[{"a":53,"b":59}]}],"statement":"UPDATE spaces SET owner_email = :owner! WHERE slug = :space!"};

/**
 * Query generated from SQL:
 * ```
 * UPDATE spaces SET owner_email = :owner! WHERE slug = :space!
 * ```
 */
export const setOwner = new PreparedQuery<ISetOwnerParams,ISetOwnerResult>(setOwnerIR);


/** 'DeleteSpaceViewers' parameters type */
export interface IDeleteSpaceViewersParams {
  space: string;
}

/** 'DeleteSpaceViewers' return type */
export type IDeleteSpaceViewersResult = void;

/** 'DeleteSpaceViewers' query type */
export interface IDeleteSpaceViewersQuery {
  params: IDeleteSpaceViewersParams;
  result: IDeleteSpaceViewersResult;
}

const deleteSpaceViewersIR: any = {"usedParamSet":{"space":true},"params":[{"name":"space","required":true,"transform":{"type":"scalar"},"locs":[{"a":45,"b":51}]}],"statement":"DELETE FROM space_viewers WHERE space_slug = :space!"};

/**
 * Query generated from SQL:
 * ```
 * DELETE FROM space_viewers WHERE space_slug = :space!
 * ```
 */
export const deleteSpaceViewers = new PreparedQuery<IDeleteSpaceViewersParams,IDeleteSpaceViewersResult>(deleteSpaceViewersIR);


/** 'InsertSpaceViewers' parameters type */
export interface IInsertSpaceViewersParams {
  emails: stringArray;
  space: string;
}

/** 'InsertSpaceViewers' return type */
export type IInsertSpaceViewersResult = void;

/** 'InsertSpaceViewers' query type */
export interface IInsertSpaceViewersQuery {
  params: IInsertSpaceViewersParams;
  result: IInsertSpaceViewersResult;
}

const insertSpaceViewersIR: any = {"usedParamSet":{"space":true,"emails":true},"params":[{"name":"space","required":true,"transform":{"type":"scalar"},"locs":[{"a":53,"b":59}]},{"name":"emails","required":true,"transform":{"type":"scalar"},"locs":[{"a":69,"b":76}]}],"statement":"INSERT INTO space_viewers (space_slug, email)\nSELECT :space!, unnest(:emails!::text[])"};

/**
 * Query generated from SQL:
 * ```
 * INSERT INTO space_viewers (space_slug, email)
 * SELECT :space!, unnest(:emails!::text[])
 * ```
 */
export const insertSpaceViewers = new PreparedQuery<IInsertSpaceViewersParams,IInsertSpaceViewersResult>(insertSpaceViewersIR);


/** 'DeletePrototypeViewers' parameters type */
export interface IDeletePrototypeViewersParams {
  space: string;
}

/** 'DeletePrototypeViewers' return type */
export type IDeletePrototypeViewersResult = void;

/** 'DeletePrototypeViewers' query type */
export interface IDeletePrototypeViewersQuery {
  params: IDeletePrototypeViewersParams;
  result: IDeletePrototypeViewersResult;
}

const deletePrototypeViewersIR: any = {"usedParamSet":{"space":true},"params":[{"name":"space","required":true,"transform":{"type":"scalar"},"locs":[{"a":49,"b":55}]}],"statement":"DELETE FROM prototype_viewers WHERE space_slug = :space!"};

/**
 * Query generated from SQL:
 * ```
 * DELETE FROM prototype_viewers WHERE space_slug = :space!
 * ```
 */
export const deletePrototypeViewers = new PreparedQuery<IDeletePrototypeViewersParams,IDeletePrototypeViewersResult>(deletePrototypeViewersIR);


/** 'InsertPrototypeViewers' parameters type */
export interface IInsertPrototypeViewersParams {
  emails: stringArray;
  prototypeIds: stringArray;
  space: string;
}

/** 'InsertPrototypeViewers' return type */
export type IInsertPrototypeViewersResult = void;

/** 'InsertPrototypeViewers' query type */
export interface IInsertPrototypeViewersQuery {
  params: IInsertPrototypeViewersParams;
  result: IInsertPrototypeViewersResult;
}

const insertPrototypeViewersIR: any = {"usedParamSet":{"space":true,"prototypeIds":true,"emails":true},"params":[{"name":"space","required":true,"transform":{"type":"scalar"},"locs":[{"a":71,"b":77}]},{"name":"prototypeIds","required":true,"transform":{"type":"scalar"},"locs":[{"a":94,"b":107}]},{"name":"emails","required":true,"transform":{"type":"scalar"},"locs":[{"a":118,"b":125}]}],"statement":"INSERT INTO prototype_viewers (space_slug, prototype_id, email)\nSELECT :space!, * FROM unnest(:prototypeIds!::text[], :emails!::text[])"};

/**
 * Query generated from SQL:
 * ```
 * INSERT INTO prototype_viewers (space_slug, prototype_id, email)
 * SELECT :space!, * FROM unnest(:prototypeIds!::text[], :emails!::text[])
 * ```
 */
export const insertPrototypeViewers = new PreparedQuery<IInsertPrototypeViewersParams,IInsertPrototypeViewersResult>(insertPrototypeViewersIR);


/** 'RolesOf' parameters type */
export interface IRolesOfParams {
  email: string;
}

/** 'RolesOf' return type */
export interface IRolesOfResult {
  owner_email: string;
  slug: string;
}

/** 'RolesOf' query type */
export interface IRolesOfQuery {
  params: IRolesOfParams;
  result: IRolesOfResult;
}

const rolesOfIR: any = {"usedParamSet":{"email":true},"params":[{"name":"email","required":true,"transform":{"type":"scalar"},"locs":[{"a":57,"b":63},{"a":131,"b":137}]}],"statement":"SELECT slug, owner_email FROM spaces\nWHERE owner_email = :email! OR slug IN (\n  SELECT space_slug FROM space_viewers WHERE email = :email!\n)"};

/**
 * Query generated from SQL:
 * ```
 * SELECT slug, owner_email FROM spaces
 * WHERE owner_email = :email! OR slug IN (
 *   SELECT space_slug FROM space_viewers WHERE email = :email!
 * )
 * ```
 */
export const rolesOf = new PreparedQuery<IRolesOfParams,IRolesOfResult>(rolesOfIR);


