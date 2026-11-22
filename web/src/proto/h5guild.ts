import type { Field } from "./schema.ts";

export const H5_GUILD_VIEW = 13550;
export const guildViewRequest: readonly Field[] = [["view", "uint8"], ["career", "uint8"]];
export const guildViewReply: readonly Field[] = [["code", "uint8"], ["msg", "string"], ["data", "string"]];
