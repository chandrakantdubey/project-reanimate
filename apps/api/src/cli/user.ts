/**
 * Manage hosted-demo accounts from the server shell. There is no sign-up endpoint.
 *
 *   node apps/api/dist/cli/user.js add <email> <viewer|operator|approver>
 *   node apps/api/dist/cli/user.js reset-password <email>
 *   node apps/api/dist/cli/user.js set-role <email> <role>
 *   node apps/api/dist/cli/user.js list
 *   node apps/api/dist/cli/user.js remove <email>
 *
 * Passwords are generated and printed once; only an scrypt hash is stored.
 * Any password or role change ends that user's sessions.
 */
import { createPool, generatePassword, loadEnv, runMigrations, upsertUser, ROLES, type Role } from "@reanimate/core";

function usage(): never {
  console.error("usage: user.js add <email> <role> | reset-password <email> | set-role <email> <role> | list | remove <email>");
  console.error(`roles: ${ROLES.join(", ")}`);
  process.exit(2);
}

function role(value: string | undefined): Role {
  if (!value || !(ROLES as readonly string[]).includes(value)) usage();
  return value as Role;
}

function email(value: string | undefined): string {
  if (!value || !/^[^\s@]+@[^\s@]+$/.test(value)) usage();
  return value.trim().toLowerCase();
}

async function main() {
  loadEnv();
  const url = process.env["DATABASE_URL"];
  if (!url) throw new Error("DATABASE_URL is not set");
  const pool = createPool(url);
  try {
    await runMigrations(pool);
    const [cmd, a, b] = process.argv.slice(2);
    switch (cmd) {
      case "add": {
        const password = generatePassword();
        await upsertUser(pool, email(a), role(b), password);
        console.log(`${email(a)} (${b})\npassword: ${password}`);
        break;
      }
      case "reset-password": {
        const existing = await pool.query<{ role: Role }>("SELECT role FROM users WHERE email = $1", [email(a)]);
        if (!existing.rows[0]) throw new Error(`No user ${email(a)}`);
        const password = generatePassword();
        await upsertUser(pool, email(a), existing.rows[0].role, password);
        console.log(`${email(a)}\npassword: ${password}`);
        break;
      }
      case "set-role": {
        const r = role(b);
        const res = await pool.query("UPDATE users SET role = $2 WHERE email = $1 RETURNING id", [email(a), r]);
        if (res.rowCount === 0) throw new Error(`No user ${email(a)}`);
        await pool.query("DELETE FROM sessions WHERE user_id = $1", [res.rows[0].id]);
        console.log(`${email(a)} is now ${r}`);
        break;
      }
      case "list": {
        const res = await pool.query<{ email: string; role: string; created_at: Date; sessions: string }>(
          `SELECT u.email, u.role, u.created_at,
                  (SELECT count(*) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > now())::text AS sessions
           FROM users u ORDER BY u.created_at`
        );
        for (const u of res.rows) console.log(`${u.email}\t${u.role}\tsessions=${u.sessions}\tcreated=${u.created_at.toISOString()}`);
        if (res.rows.length === 0) console.log("(no users)");
        break;
      }
      case "remove": {
        const res = await pool.query("DELETE FROM users WHERE email = $1", [email(a)]);
        console.log(res.rowCount ? `removed ${email(a)}` : `no user ${email(a)}`);
        break;
      }
      default:
        usage();
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
