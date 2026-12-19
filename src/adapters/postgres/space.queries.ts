/** Types generated for queries found in "src/adapters/postgres/space.sql" */
import { PreparedQuery } from '@pgtyped/runtime';

export type DateOrString = Date | string;

export type stringArray = (string)[];

/** 'InsertSpace' parameters type */
export interface IInsertSpaceParams {
  createdAt: DateOrString;
  name: string;
  owner: string;
  slug: string;
}

/** 'InsertSpace' return type */
export interface IInsertSpaceResult {
  slug: string;
}

/** 'InsertSpace' query type */
export interface IInsertSpaceQuery {
  params: IInsertSpaceParams;
  result: IInsertSpaceResult;
}

const insertSpaceIR: any = {"usedParamSet":{"slug":true,"name":true,"owner":true,"createdAt":true},"params":[{"name":"slug","required":true,"transform":{"type":"scalar"},"locs":[{"a":65,"b":70}]},{"name":"name","required":true,"transform":{"type":"scalar"},"locs":[{"a":73,"b":78}]},{"name":"owner","required":true,"transform":{"type":"scalar"},"locs":[{"a":81,"b":87}]},{"name":"createdAt","required":true,"transform":{"type":"scalar"},"locs":[{"a":90,"b":100}]}],"statement":"INSERT INTO spaces (slug, name, owner_email, created_at)\nVALUES (:slug!, :name!, :owner!, :createdAt!)\nON CONFLICT (slug) DO NOTHING\nRETURNING slug"};

/**
 * Query generated from SQL:
 * ```
 * INSERT INTO spaces (slug, name, owner_email, created_at)
 * VALUES (:slug!, :name!, :owner!, :createdAt!)
 * ON CONFLICT (slug) DO NOTHING
 * RETURNING slug
 * ```
 */
export const insertSpace = new PreparedQuery<IInsertSpaceParams,IInsertSpaceResult>(insertSpaceIR);


/** 'FindSpacesBySlugs' parameters type */
export interface IFindSpacesBySlugsParams {
  slugs: stringArray;
}

/** 'FindSpacesBySlugs' return type */
export interface IFindSpacesBySlugsResult {
  created_at: Date;
  name: string;
  slug: string;
}

/** 'FindSpacesBySlugs' query type */
export interface IFindSpacesBySlugsQuery {
  params: IFindSpacesBySlugsParams;
  result: IFindSpacesBySlugsResult;
}

const findSpacesBySlugsIR: any = {"usedParamSet":{"slugs":true},"params":[{"name":"slugs","required":true,"transform":{"type":"scalar"},"locs":[{"a":60,"b":66}]}],"statement":"SELECT slug, name, created_at FROM spaces\nWHERE slug = ANY (:slugs!::text[])"};

/**
 * Query generated from SQL:
 * ```
 * SELECT slug, name, created_at FROM spaces
 * WHERE slug = ANY (:slugs!::text[])
 * ```
 */
export const findSpacesBySlugs = new PreparedQuery<IFindSpacesBySlugsParams,IFindSpacesBySlugsResult>(findSpacesBySlugsIR);


