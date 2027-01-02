/**
 * For a Prisma filter with `mode: "insensitive"`. To Postgres that is a pattern, in which "_" is
 * any letter and "%" any number of them.
 */
export const literally = (text: string) => text.replace(/[\\%_]/g, "\\$&")
