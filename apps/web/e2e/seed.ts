/**
 * Puts posts into the e2e database: there is no write API yet (design D14).
 */
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'

export type SeedPost = {
  slug: string
  title: string
  summary?: string
  body?: string
  status?: 'draft' | 'published' | 'unpublished'
  /** ISO 8601; required unless the post is a draft. */
  publishedAt?: string
  /** ISO 8601; the database's now() when not given. */
  updatedAt?: string
  /** The tags readers see, as the author spells them. */
  tags?: string[]
  /** The account that wrote it; the site owner when not given. */
  userId?: string
}

/** The api's match key, close enough for the names these specs seed. */
const tagKey = (name: string) => name.normalize('NFKC').toLowerCase().replace(/\s/g, '')

function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) {
    throw new Error(`环境变量 ${name} 未设置，请通过 scripts/e2e.sh 或 make e2e 运行本测试。`)
  }
  return value
}

/** Runs `docker compose` against the e2e stack. No shell, so nothing is expanded. */
export function compose(args: string[], input?: string, env?: Record<string, string>): void {
  execFileSync(
    'docker',
    [
      'compose',
      '-p',
      requireEnv('E2E_COMPOSE_PROJECT'),
      '-f',
      requireEnv('E2E_COMPOSE_FILE'),
      ...args,
    ],
    { input, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...env } },
  )
}

const recreateApi = (env?: Record<string, string>) =>
  compose(['up', '-d', '--no-deps', '--wait', 'api'], undefined, env)

/**
 * Recreates the api container alone, with the three switches as given. scripts/e2e.sh turns all
 * of them on; `restoreSwitches` goes back to that, and belongs in a `finally`.
 */
export function setSwitches(on: { profiles: boolean; views: boolean; reactions: boolean }): void {
  recreateApi({
    AUTHOR_PROFILES_ENABLED: String(on.profiles),
    VIEW_COUNT_ENABLED: String(on.views),
    REACTIONS_ENABLED: String(on.reactions),
  })
}

export const restoreSwitches = (): void => recreateApi()

/**
 * Switches open writing on or off, which takes a new api container; the suite runs with it off, as
 * the site does. Whoever switches it on switches it off again (add-open-writing design D23).
 */
export function openWriting(on: boolean): void {
  recreateApi({ OPEN_WRITING_ENABLED: on ? 'true' : '' })
}

/** SQL goes through stdin, where psql expands :'name' into a quoted literal. */
function psql(sql: string, vars: Record<string, string> = {}): void {
  compose(
    [
      'exec',
      '-T',
      'postgres',
      'psql',
      '-U',
      'curryxu',
      '-d',
      'curryxu',
      '-v',
      'ON_ERROR_STOP=1',
      '--single-transaction',
      ...Object.entries(vars).flatMap(([name, value]) => ['-v', `${name}=${value}`]),
    ],
    sql,
  )
}

export function seedPosts(posts: SeedPost[]): void {
  const vars: Record<string, string> = {}
  const statements = posts.map((post, i) => {
    Object.assign(vars, {
      [`id${i}`]: randomUUID(),
      [`slug${i}`]: post.slug,
      [`title${i}`]: post.title,
      [`summary${i}`]: post.summary ?? `${post.title}的摘要`,
      [`body${i}`]: post.body ?? '正文',
      [`status${i}`]: post.status ?? 'published',
      [`published${i}`]: post.publishedAt ?? '',
      [`updated${i}`]: post.updatedAt ?? '',
      [`tags${i}`]: JSON.stringify(post.tags ?? []),
      [`keys${i}`]: JSON.stringify((post.tags ?? []).map(tagKey)),
      [`user${i}`]: post.userId ?? '',
    })
    return `
      INSERT INTO posts
        (id, title, summary, body_markdown, status, published_at, tags, tag_keys, user_id)
      VALUES (:'id${i}', :'title${i}', :'summary${i}', :'body${i}', :'status${i}',
              nullif(:'published${i}', '')::timestamptz,
              ARRAY(SELECT jsonb_array_elements_text(:'tags${i}'::jsonb)),
              ARRAY(SELECT jsonb_array_elements_text(:'keys${i}'::jsonb)),
              nullif(:'user${i}', ''));
      INSERT INTO post_slugs (slug, post_id, is_current) VALUES (:'slug${i}', :'id${i}', true);
      UPDATE posts SET updated_at = coalesce(nullif(:'updated${i}', '')::timestamptz, updated_at)
      WHERE id = :'id${i}';`
  })
  psql(statements.join('\n'), vars)
}

/** Gives the post a new current slug; the old one stays behind as history. */
export function renameSlug(from: string, to: string): void {
  psql(
    `UPDATE post_slugs SET is_current = false WHERE slug = :'from';
     INSERT INTO post_slugs (slug, post_id, is_current)
     SELECT :'to', post_id, true FROM post_slugs WHERE slug = :'from';`,
    { from, to },
  )
}

/** Takes a post off the site. */
export function unpublish(slug: string): void {
  psql(
    `UPDATE posts SET status = 'unpublished'
     WHERE id = (SELECT post_id FROM post_slugs WHERE slug = :'slug');`,
    { slug },
  )
}

/** Sets the view count of a seeded post; an unknown slug fails, as post_id cannot be null. */
export function setViews(slug: string, views: number): void {
  psql(
    `INSERT INTO post_view_counts (post_id, views)
     VALUES ((SELECT post_id FROM post_slugs WHERE slug = :'slug'), :'views'::bigint);`,
    { slug, views: String(views) },
  )
}

/**
 * Gives a seeded post `count` likes, each from an account that exists nowhere else; an unknown
 * slug fails, as post_id cannot be null.
 */
export function seedLikes(slug: string, count: number): void {
  psql(
    `INSERT INTO post_likes (post_id, user_id)
     SELECT (SELECT post_id FROM post_slugs WHERE slug = :'slug'), 'e2e-liker-' || n
     FROM generate_series(1, :'count'::int) AS n;`,
    { slug, count: String(count) },
  )
}

/**
 * Lets an account have favorited these posts, a minute apart; the last is the newest. Not through
 * the api, which allows an account only 30 of these a minute.
 */
export function seedFavorites(userId: string, slugs: string[]): void {
  psql(
    `INSERT INTO post_favorites (post_id, user_id, created_at)
     SELECT post_id, :'user', now() - interval '1 day' + n * interval '1 minute'
     FROM jsonb_array_elements_text(:'slugs'::jsonb) WITH ORDINALITY AS asked (slug, n)
     JOIN post_slugs USING (slug);`,
    { user: userId, slugs: JSON.stringify(slugs) },
  )
}

/** Lets the author edit the seeded posts, as the migration did for the posts of that time. */
export function seedWorkingCopies(): void {
  psql(`
    INSERT INTO post_working_copies (id, slug, title, summary, body_markdown)
    SELECT posts.id, slug, title, summary, body_markdown
    FROM posts JOIN post_slugs ON post_id = posts.id AND is_current;`)
}

export function clearPosts(): void {
  // TRUNCATE, because the trigger that keeps used slugs rejects DELETE.
  // The view counts, likes and favorites refer to posts, so they have to go in the same statement.
  psql('TRUNCATE post_slugs, posts, post_view_counts, post_likes, post_favorites, readers;')
}

/** Sets when the author last saved a post, so that a test does not depend on the clock. */
export function setSavedAt(id: string, savedAt: string): void {
  psql(`UPDATE post_working_copies SET updated_at = :'savedAt'::timestamptz WHERE id = :'id';`, {
    id,
    savedAt,
  })
}

/** Removes a post the authoring API created; `clearPosts` leaves working copies behind. */
export function deleteWorkingCopy(id: string): void {
  psql(`DELETE FROM post_working_copies WHERE id = :'id';`, { id })
}

/** Empties the authoring list; `clearPosts` does not. */
export function clearWorkingCopies(): void {
  // What is submitted refers to them, so it has to go in the same statement.
  psql('TRUNCATE post_working_copies, post_reviews;')
}

/** Forgets the uploaded images; their objects stay in the stand-in for S3 until it is restarted. */
export function clearMedia(): void {
  psql('TRUNCATE media;')
}

/** Lists an account as an invited writer; `removeWriter` takes it off again. */
export function addWriter(userId: string): void {
  psql(`INSERT INTO authors (user_id) VALUES (:'userId') ON CONFLICT DO NOTHING;`, { userId })
}

/**
 * Removes the writer with their working copies, what they submitted, their images and a stop.
 * Rows of `posts` stay: clear those with `clearPosts`.
 */
export function removeWriter(userId: string): void {
  psql(
    `DELETE FROM post_reviews WHERE user_id = :'userId';
     DELETE FROM post_working_copies WHERE user_id = :'userId';
     DELETE FROM media WHERE user_id = :'userId';
     DELETE FROM writing_stops WHERE user_id = :'userId';
     DELETE FROM authors WHERE user_id = :'userId';`,
    { userId },
  )
}

/**
 * Rows alone, to be counted: `images` uploads of today with `imageBytes` each, and `drafts`.
 * Nothing is put into storage.
 */
export function seedUsage(
  userId: string,
  usage: { images: number; imageBytes: number; drafts: number },
): void {
  psql(
    `INSERT INTO media (id, ext, width, height, size_bytes, user_id)
     SELECT gen_random_uuid(), 'png', 20, 10, :'imageBytes'::int, :'userId'
     FROM generate_series(1, :'images'::int);
     INSERT INTO post_working_copies (id, title, user_id)
     SELECT gen_random_uuid(), '示例草稿 ' || n, :'userId'
     FROM generate_series(1, :'drafts'::int) AS n;`,
    {
      userId,
      images: String(usage.images),
      imageBytes: String(usage.imageBytes),
      drafts: String(usage.drafts),
    },
  )
}

/** A profile for another writer; the site owner's is there from the migration. */
export function seedAuthor(author: {
  userId: string
  handle: string
  name: string
  bio?: string
}): void {
  psql(
    `INSERT INTO author_profiles (id, user_id, handle, name, bio)
     VALUES (:'id', :'userId', :'handle', :'name', :'bio');`,
    { id: randomUUID(), bio: '', ...author },
  )
}

/**
 * Lets an account follow these authors, the last the most recent. Not through the api, which
 * allows an account only 30 of these a minute.
 */
export function seedFollows(userId: string, handles: string[]): void {
  psql(
    `INSERT INTO author_follows (user_id, author_id, created_at)
     SELECT :'user', id, now() - interval '1 day' + n * interval '1 minute'
     FROM jsonb_array_elements_text(:'handles'::jsonb) WITH ORDINALITY AS asked (handle, n)
     JOIN author_profiles USING (handle);`,
    { user: userId, handles: JSON.stringify(handles) },
  )
}

/** Forgets who follows whom; the site owner's profile, unlike the others, is never deleted. */
export function clearFollows(): void {
  psql('TRUNCATE author_follows;')
}

/** Leaves only the site owner's profile; `clearPosts` does not. */
export function clearAuthors(): void {
  psql('DELETE FROM author_profiles WHERE user_id IS NOT NULL;')
}

/** Puts an account other than the site owner's on the author list. */
export function seedWriter(userId: string): void {
  psql(`INSERT INTO authors (user_id) VALUES (:'userId');`, { userId })
}

/** Stops an account's writing, as the site owner would. */
export function stopWriter(userId: string): void {
  psql(`INSERT INTO writing_stops (user_id, stopped_at) VALUES (:'userId', now());`, { userId })
}

/** Takes every invited writer off the list, with the stops and the addresses of those who left. */
export function clearWriters(): void {
  psql('DELETE FROM authors; TRUNCATE retired_handles, writing_stops;')
}

/** Points an image's row at an object that is not there: reading it fails. */
export function loseImageObject(id: string): void {
  psql(`UPDATE media SET ext = 'webp' WHERE id = :'id';`, { id })
}
