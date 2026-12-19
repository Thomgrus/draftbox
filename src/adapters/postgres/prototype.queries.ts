/** Types generated for queries found in "src/adapters/postgres/prototype.sql" */
import { PreparedQuery } from '@pgtyped/runtime';

export type DateOrString = Date | string;

/** 'InsertPrototype' parameters type */
export interface IInsertPrototypeParams {
  createdAt: DateOrString;
  id: string;
  label: string;
  spaceSlug: string;
}

/** 'InsertPrototype' return type */
export interface IInsertPrototypeResult {
  id: string;
}

/** 'InsertPrototype' query type */
export interface IInsertPrototypeQuery {
  params: IInsertPrototypeParams;
  result: IInsertPrototypeResult;
}

const insertPrototypeIR: any = {"usedParamSet":{"id":true,"spaceSlug":true,"label":true,"createdAt":true},"params":[{"name":"id","required":true,"transform":{"type":"scalar"},"locs":[{"a":67,"b":70}]},{"name":"spaceSlug","required":true,"transform":{"type":"scalar"},"locs":[{"a":73,"b":83}]},{"name":"label","required":true,"transform":{"type":"scalar"},"locs":[{"a":86,"b":92}]},{"name":"createdAt","required":true,"transform":{"type":"scalar"},"locs":[{"a":95,"b":105}]}],"statement":"INSERT INTO prototypes (id, space_slug, label, created_at)\nVALUES (:id!, :spaceSlug!, :label!, :createdAt!)\nON CONFLICT (id) DO NOTHING\nRETURNING id"};

/**
 * Query generated from SQL:
 * ```
 * INSERT INTO prototypes (id, space_slug, label, created_at)
 * VALUES (:id!, :spaceSlug!, :label!, :createdAt!)
 * ON CONFLICT (id) DO NOTHING
 * RETURNING id
 * ```
 */
export const insertPrototype = new PreparedQuery<IInsertPrototypeParams,IInsertPrototypeResult>(insertPrototypeIR);


/** 'FindPrototypeById' parameters type */
export interface IFindPrototypeByIdParams {
  id: string;
}

/** 'FindPrototypeById' return type */
export interface IFindPrototypeByIdResult {
  created_at: Date;
  id: string;
  label: string;
  space_slug: string;
}

/** 'FindPrototypeById' query type */
export interface IFindPrototypeByIdQuery {
  params: IFindPrototypeByIdParams;
  result: IFindPrototypeByIdResult;
}

const findPrototypeByIdIR: any = {"usedParamSet":{"id":true},"params":[{"name":"id","required":true,"transform":{"type":"scalar"},"locs":[{"a":68,"b":71}]}],"statement":"SELECT id, space_slug, label, created_at FROM prototypes WHERE id = :id!"};

/**
 * Query generated from SQL:
 * ```
 * SELECT id, space_slug, label, created_at FROM prototypes WHERE id = :id!
 * ```
 */
export const findPrototypeById = new PreparedQuery<IFindPrototypeByIdParams,IFindPrototypeByIdResult>(findPrototypeByIdIR);


/** 'FindPrototypesBySpace' parameters type */
export interface IFindPrototypesBySpaceParams {
  space: string;
}

/** 'FindPrototypesBySpace' return type */
export interface IFindPrototypesBySpaceResult {
  created_at: Date;
  id: string;
  label: string;
  space_slug: string;
}

/** 'FindPrototypesBySpace' query type */
export interface IFindPrototypesBySpaceQuery {
  params: IFindPrototypesBySpaceParams;
  result: IFindPrototypesBySpaceResult;
}

const findPrototypesBySpaceIR: any = {"usedParamSet":{"space":true},"params":[{"name":"space","required":true,"transform":{"type":"scalar"},"locs":[{"a":76,"b":82}]}],"statement":"SELECT id, space_slug, label, created_at\nFROM prototypes WHERE space_slug = :space!"};

/**
 * Query generated from SQL:
 * ```
 * SELECT id, space_slug, label, created_at
 * FROM prototypes WHERE space_slug = :space!
 * ```
 */
export const findPrototypesBySpace = new PreparedQuery<IFindPrototypesBySpaceParams,IFindPrototypesBySpaceResult>(findPrototypesBySpaceIR);


