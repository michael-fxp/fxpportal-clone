/*
 * Text matching for D1 queries. Never LIKE or GLOB with a bound pattern: D1 refuses a pattern over 50 bytes ("LIKE or GLOB pattern too complex"), so a long search term or a key that
 * starts with a UUID fails on real data while short test ids hide it (issues #633 and #637). `instr` takes the text as it is, so no wildcard needs escaping and the length is free.
 */
import { z } from "zod";
import { SEARCH_CAP, searchText } from "@/lib/search-term";

/** SQL for "`column` starts with the bound prefix" (one bind: the prefix). Case-sensitive. */
export const startsWithSql = (column: string) => `instr(${column}, ?) = 1`;

/**
 * SQL for "`column` contains the bound term", case-insensitive for A-Z only and with no accent folding (what LIKE did, and what SQLite's `lower` does without ICU).
 * `%` and `_` in the term are plain characters. `bind` is the placeholder (`?` or a numbered one such as `?1`); the term is bound as typed. A NULL column never matches.
 */
export const containsSql = (column: string, bind = "?") => `instr(lower(${column}), lower(${bind})) > 0`;

/** A search term in a zod query (`q: searchTerm()`): trimmed and cut to `cap` characters, never refused for being long (issue #642). Absent stays absent. */
export const searchTerm = (cap = SEARCH_CAP) => z.preprocess(value => (value === undefined ? undefined : searchText(value, cap)), z.string().optional());
