/** Types generated for queries found in "src/adapters/postgres/prototype-version.sql" */
import { PreparedQuery } from '@pgtyped/runtime';

export type DateOrString = Date | string;

export type NumberOrString = number | string;

export type NumberOrStringArray = (NumberOrString)[];

export type stringArray = (string)[];

/** 'LatestVersion' parameters type */
export interface ILatestVersionParams {
  prototypeId: string;
}

/** 'LatestVersion' return type */
export interface ILatestVersionResult {
  created_at: Date;
  hash: string;
  number: number;
  path: string;
  size: string;
}

/** 'LatestVersion' query type */
export interface ILatestVersionQuery {
  params: ILatestVersionParams;
  result: ILatestVersionResult;
}

const latestVersionIR: any = {"usedParamSet":{"prototypeId":true},"params":[{"name":"prototypeId","required":true,"transform":{"type":"scalar"},"locs":[{"a":332,"b":344},{"a":435,"b":447}]}],"statement":"-- One statement, so that a version is read with all of its files. Every\n-- version has at least its entry page, so the join loses none.\nSELECT version.number, version.created_at, file.path, file.hash, file.size\nFROM prototype_versions AS version\nJOIN version_files AS file USING (prototype_id, number)\nWHERE version.prototype_id = :prototypeId! AND version.number = (\n  SELECT max(number) FROM prototype_versions WHERE prototype_id = :prototypeId!\n)"};

/**
 * Query generated from SQL:
 * ```
 * -- One statement, so that a version is read with all of its files. Every
 * -- version has at least its entry page, so the join loses none.
 * SELECT version.number, version.created_at, file.path, file.hash, file.size
 * FROM prototype_versions AS version
 * JOIN version_files AS file USING (prototype_id, number)
 * WHERE version.prototype_id = :prototypeId! AND version.number = (
 *   SELECT max(number) FROM prototype_versions WHERE prototype_id = :prototypeId!
 * )
 * ```
 */
export const latestVersion = new PreparedQuery<ILatestVersionParams,ILatestVersionResult>(latestVersionIR);


/** 'LockPrototype' parameters type */
export interface ILockPrototypeParams {
  prototypeId: string;
}

/** 'LockPrototype' return type */
export type ILockPrototypeResult = void;

/** 'LockPrototype' query type */
export interface ILockPrototypeQuery {
  params: ILockPrototypeParams;
  result: ILockPrototypeResult;
}

const lockPrototypeIR: any = {"usedParamSet":{"prototypeId":true},"params":[{"name":"prototypeId","required":true,"transform":{"type":"scalar"},"locs":[{"a":233,"b":245}]}],"statement":"-- Holds the prototype until the transaction ends, so that another publication\n-- waits here and then reads the version this one stored: next is asked once,\n-- with the latest that stays the latest.\nSELECT FROM prototypes WHERE id = :prototypeId! FOR NO KEY UPDATE"};

/**
 * Query generated from SQL:
 * ```
 * -- Holds the prototype until the transaction ends, so that another publication
 * -- waits here and then reads the version this one stored: next is asked once,
 * -- with the latest that stays the latest.
 * SELECT FROM prototypes WHERE id = :prototypeId! FOR NO KEY UPDATE
 * ```
 */
export const lockPrototype = new PreparedQuery<ILockPrototypeParams,ILockPrototypeResult>(lockPrototypeIR);


/** 'InsertVersion' parameters type */
export interface IInsertVersionParams {
  createdAt: DateOrString;
  number: number;
  prototypeId: string;
}

/** 'InsertVersion' return type */
export type IInsertVersionResult = void;

/** 'InsertVersion' query type */
export interface IInsertVersionQuery {
  params: IInsertVersionParams;
  result: IInsertVersionResult;
}

const insertVersionIR: any = {"usedParamSet":{"prototypeId":true,"number":true,"createdAt":true},"params":[{"name":"prototypeId","required":true,"transform":{"type":"scalar"},"locs":[{"a":74,"b":86}]},{"name":"number","required":true,"transform":{"type":"scalar"},"locs":[{"a":89,"b":96}]},{"name":"createdAt","required":true,"transform":{"type":"scalar"},"locs":[{"a":99,"b":109}]}],"statement":"INSERT INTO prototype_versions (prototype_id, number, created_at)\nVALUES (:prototypeId!, :number!, :createdAt!)"};

/**
 * Query generated from SQL:
 * ```
 * INSERT INTO prototype_versions (prototype_id, number, created_at)
 * VALUES (:prototypeId!, :number!, :createdAt!)
 * ```
 */
export const insertVersion = new PreparedQuery<IInsertVersionParams,IInsertVersionResult>(insertVersionIR);


/** 'InsertVersionFiles' parameters type */
export interface IInsertVersionFilesParams {
  hashes: stringArray;
  number: number;
  paths: stringArray;
  prototypeId: string;
  sizes: NumberOrStringArray;
}

/** 'InsertVersionFiles' return type */
export type IInsertVersionFilesResult = void;

/** 'InsertVersionFiles' query type */
export interface IInsertVersionFilesQuery {
  params: IInsertVersionFilesParams;
  result: IInsertVersionFilesResult;
}

const insertVersionFilesIR: any = {"usedParamSet":{"prototypeId":true,"number":true,"paths":true,"hashes":true,"sizes":true},"params":[{"name":"prototypeId","required":true,"transform":{"type":"scalar"},"locs":[{"a":74,"b":86}]},{"name":"number","required":true,"transform":{"type":"scalar"},"locs":[{"a":89,"b":96}]},{"name":"paths","required":true,"transform":{"type":"scalar"},"locs":[{"a":113,"b":119}]},{"name":"hashes","required":true,"transform":{"type":"scalar"},"locs":[{"a":130,"b":137}]},{"name":"sizes","required":true,"transform":{"type":"scalar"},"locs":[{"a":148,"b":154}]}],"statement":"INSERT INTO version_files (prototype_id, number, path, hash, size)\nSELECT :prototypeId!, :number!, *\nFROM unnest(:paths!::text[], :hashes!::text[], :sizes!::bigint[])"};

/**
 * Query generated from SQL:
 * ```
 * INSERT INTO version_files (prototype_id, number, path, hash, size)
 * SELECT :prototypeId!, :number!, *
 * FROM unnest(:paths!::text[], :hashes!::text[], :sizes!::bigint[])
 * ```
 */
export const insertVersionFiles = new PreparedQuery<IInsertVersionFilesParams,IInsertVersionFilesResult>(insertVersionFilesIR);


