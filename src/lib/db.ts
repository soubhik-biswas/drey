import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { dataDir } from "./config";

export const MIGRATIONS: string[] = [
  `
  create table meta (key text primary key, value text);
  create table users (
    id integer primary key,
    email text not null unique collate nocase,
    name text not null,
    role text not null check (role in ('owner', 'guest')),
    password_hash text,
    created_at integer not null,
    last_seen_at integer
  );
  create table sessions (
    id text primary key,
    user_id integer not null references users(id) on delete cascade,
    created_at integer not null,
    expires_at integer not null,
    ip text,
    user_agent text
  );
  create table passkeys (
    id text primary key,
    user_id integer not null references users(id) on delete cascade,
    public_key blob not null,
    counter integer not null default 0,
    transports text,
    name text,
    created_at integer not null,
    last_used_at integer
  );
  create table challenges (
    id text primary key,
    challenge text not null,
    user_id integer,
    purpose text not null,
    expires_at integer not null
  );
  create table resets (
    token_hash text primary key,
    user_id integer not null references users(id) on delete cascade,
    expires_at integer not null,
    used_at integer
  );
  create table buckets (
    id integer primary key,
    name text not null unique,
    region text not null,
    auth text not null check (auth in ('key', 'role')),
    access_key_id text,
    secret_enc text,
    created_at integer not null,
    reachable integer not null default 1,
    last_error text,
    versioning text,
    cors_ok integer,
    encryption text,
    scan_state text not null default 'idle',
    scan_listed integer not null default 0,
    scan_total integer,
    scan_current text,
    scan_started_at integer,
    scan_finished_at integer,
    scan_error text,
    scan_generation integer not null default 0
  );
  create table objects (
    bucket_id integer not null references buckets(id) on delete cascade,
    key text not null,
    parent text not null,
    name text not null,
    size integer not null,
    etag text,
    last_modified integer not null,
    storage_class text,
    kind text not null,
    generation integer not null default 0,
    thumb text,
    content_state text,
    primary key (bucket_id, key)
  ) without rowid;
  create index objects_parent on objects(bucket_id, parent, name);
  create index objects_kind_time on objects(kind, last_modified);
  create table folders (
    bucket_id integer not null references buckets(id) on delete cascade,
    prefix text not null,
    parent text not null,
    name text not null,
    generation integer not null default 0,
    primary key (bucket_id, prefix)
  ) without rowid;
  create index folders_parent on folders(bucket_id, parent, name);
  create virtual table content_fts using fts5(bucket_id unindexed, key unindexed, body);
  create table shares (
    id integer primary key,
    bucket_id integer not null references buckets(id) on delete cascade,
    target text not null,
    target_type text not null check (target_type in ('bucket', 'folder', 'file')),
    kind text not null check (kind in ('user', 'link')),
    user_id integer references users(id) on delete cascade,
    invite_email text,
    invite_token_hash text unique,
    invite_used_at integer,
    link_token text unique,
    password_hash text,
    role text not null check (role in ('viewer', 'uploader', 'editor')),
    message text,
    ends_at integer not null,
    created_by integer not null references users(id),
    created_at integer not null,
    stopped_at integer
  );
  create index shares_user on shares(user_id);
  create index shares_target on shares(bucket_id, target);
  create table uploads (
    id text primary key,
    bucket_id integer not null references buckets(id) on delete cascade,
    key text not null,
    upload_id text,
    size integer not null,
    part_size integer,
    principal text not null,
    allow_replace integer not null default 0,
    created_at integer not null,
    completed_at integer
  );
  create table activity (
    id integer primary key,
    at integer not null,
    user_id integer,
    actor text not null,
    action text not null,
    bucket_id integer,
    key text,
    detail text
  );
  create index activity_at on activity(at);
  `,
  `
  alter table objects add column uploaded_by text;
  alter table objects add column uploaded_via text;
  alter table objects add column taken_at integer;
  alter table objects add column width integer;
  alter table objects add column height integer;
  alter table objects add column camera text;
  alter table objects add column duration real;
  alter table objects add column media_info text;
  alter table objects add column meta_state text;
  create index objects_taken on objects(kind, coalesce(taken_at, last_modified));
  alter table shares add column last_used_at integer;
  alter table shares add column allow_download integer not null default 1;
  alter table shares add column reminded_at integer;
  alter table buckets add column scan_every_min integer;
  alter table buckets add column last_error_at integer;
  alter table buckets add column last_error_code text;
  alter table buckets add column last_good_scan_at integer;
  alter table buckets add column scan_added integer;
  alter table buckets add column scan_removed integer;
  alter table buckets add column last_rebuild_at integer;
  alter table activity add column source text;
  drop table content_fts;
  create virtual table content_fts using fts5(bucket_id unindexed, key unindexed, page unindexed, body);
  update objects set content_state = null;
  create table api_tokens (
    id integer primary key,
    name text not null,
    token_hash text not null unique,
    role text not null check (role in ('viewer', 'uploader', 'editor')),
    bucket_id integer references buckets(id) on delete cascade,
    prefix text not null default '',
    created_at integer not null,
    last_used_at integer,
    revoked_at integer
  );
  `,
  `
  create table stars (
    user_id integer not null references users(id) on delete cascade,
    bucket_id integer not null references buckets(id) on delete cascade,
    key text not null,
    created_at integer not null,
    primary key (user_id, bucket_id, key)
  ) without rowid;
  create index stars_item on stars(bucket_id, key);
  `,
  `
  create table recent_deletes (
    id integer primary key,
    bucket_id integer not null references buckets(id) on delete cascade,
    actor text not null,
    target text not null,
    key text not null,
    marker text not null,
    at integer not null
  );
  create index recent_deletes_lookup on recent_deletes(bucket_id, actor, target, at);
  `,
  `
  alter table shares add column paused_at integer;
  `,
  `
  alter table shares add column view_count integer not null default 0;
  alter table shares add column download_count integer not null default 0;
  alter table shares add column last_viewed_at integer;
  alter table shares add column stats_since integer;
  update shares set stats_since = cast(strftime('%s', 'now') as integer) * 1000 where kind = 'link';
  `,
  `
  alter table sessions add column public_id text;
  alter table sessions add column last_seen_at integer;
  update sessions set public_id = lower(hex(randomblob(16))), last_seen_at = created_at;
  create unique index sessions_public_id on sessions(public_id);
  create index sessions_user on sessions(user_id);
  `,
  `
  create table two_step (
    user_id integer primary key references users(id) on delete cascade,
    secret_enc text not null,
    enabled_at integer,
    created_at integer not null,
    last_step integer not null default 0,
    failed_count integer not null default 0,
    failed_until integer
  );
  create table recovery_codes (
    id integer primary key,
    user_id integer not null references users(id) on delete cascade,
    code_hash text not null,
    created_at integer not null,
    used_at integer,
    used_ip text,
    used_agent text
  );
  create index recovery_codes_user on recovery_codes(user_id);
  `,
  `
  create table email_links (
    token_hash text primary key,
    user_id integer not null references users(id) on delete cascade,
    created_at integer not null,
    expires_at integer not null,
    used_at integer,
    next text
  );
  create index email_links_user on email_links(user_id);
  `,
  `
  create table tags (
    id integer primary key,
    bucket_id integer not null references buckets(id) on delete cascade,
    name text not null collate nocase,
    colour text not null,
    created_at integer not null,
    unique (bucket_id, name)
  );
  create table file_tags (
    bucket_id integer not null references buckets(id) on delete cascade,
    key text not null,
    tag_id integer not null references tags(id) on delete cascade,
    created_at integer not null,
    primary key (bucket_id, key, tag_id)
  ) without rowid;
  create index file_tags_tag on file_tags(tag_id);
  create table smart_folders (
    id integer primary key,
    user_id integer not null references users(id) on delete cascade,
    name text not null,
    rules text not null,
    created_at integer not null,
    updated_at integer not null
  );
  create index smart_folders_user on smart_folders(user_id);
  `,
  `
  create table notifications (
    id integer primary key,
    user_id integer not null references users(id) on delete cascade,
    type text not null,
    payload text not null,
    dedupe text,
    created_at integer not null,
    read_at integer
  );
  create index notifications_user on notifications(user_id, id);
  create index notifications_dedupe on notifications(user_id, dedupe, created_at);
  create table notification_prefs (
    user_id integer not null references users(id) on delete cascade,
    type text not null,
    in_app integer not null,
    primary key (user_id, type)
  ) without rowid;
  create table file_opens (
    user_id integer not null references users(id) on delete cascade,
    bucket_id integer not null references buckets(id) on delete cascade,
    key text not null,
    opened_at integer not null,
    primary key (user_id, bucket_id, key)
  ) without rowid;
  create index file_opens_recent on file_opens(user_id, opened_at);
  `,
  `
  create table albums (
    id integer primary key,
    user_id integer not null references users(id) on delete cascade,
    name text not null,
    cover_bucket_id integer,
    cover_key text,
    created_at integer not null,
    updated_at integer not null
  );
  create index albums_user on albums(user_id, updated_at);
  create table album_items (
    id integer primary key,
    album_id integer not null references albums(id) on delete cascade,
    bucket_id integer not null references buckets(id) on delete cascade,
    key text not null,
    position integer not null,
    added_by integer references users(id) on delete set null,
    added_at integer not null,
    unique (album_id, bucket_id, key)
  );
  create index album_items_key on album_items(bucket_id, key);
  create index album_items_order on album_items(album_id, position);
  create table album_links (
    id integer primary key,
    album_id integer not null references albums(id) on delete cascade,
    token text not null unique,
    password_hash text,
    allow_download integer not null default 1,
    ends_at integer not null,
    paused_at integer,
    stopped_at integer,
    opens integer not null default 0,
    last_used_at integer,
    created_by integer not null references users(id) on delete cascade,
    created_at integer not null
  );
  create index album_links_album on album_links(album_id);
  `,
  `
  alter table objects add column lat real;
  alter table objects add column lon real;
  alter table objects add column place_id integer;
  create index objects_place on objects(place_id, coalesce(taken_at, last_modified));
  create index objects_located on objects(place_id) where lat is not null;
  create table places (
    id integer primary key,
    lat real not null,
    lon real not null,
    members integer not null default 0,
    name text,
    hidden integer not null default 0,
    created_at integer not null,
    updated_at integer
  );
  update objects set meta_state = null where kind = 'image';
  `,
  `
  create table file_requests (
    id integer primary key,
    bucket_id integer not null references buckets(id) on delete cascade,
    target text not null,
    token text not null unique,
    title text not null,
    message text,
    password_hash text,
    ask_name integer not null default 1,
    ask_email integer not null default 0,
    per_person_folder integer not null default 0,
    max_file_bytes integer,
    ends_at integer not null,
    paused_at integer,
    stopped_at integer,
    created_by integer not null references users(id),
    created_at integer not null,
    last_upload_at integer,
    file_count integer not null default 0,
    byte_count integer not null default 0
  );
  create index file_requests_target on file_requests(bucket_id, target);
  create table file_request_visits (
    id text primary key,
    request_id integer not null references file_requests(id) on delete cascade,
    name text,
    email text,
    created_at integer not null,
    file_count integer not null default 0,
    byte_count integer not null default 0,
    notified_files integer not null default 0,
    finished_at integer
  );
  create index file_request_visits_request on file_request_visits(request_id);
  `,
  `
  create table access_requests (
    id integer primary key,
    bucket_id integer not null references buckets(id) on delete cascade,
    target text not null,
    target_type text not null check (target_type in ('bucket', 'folder', 'file')),
    user_id integer references users(id) on delete cascade,
    via_share_id integer references shares(id) on delete set null,
    name text not null,
    email text not null collate nocase,
    message text,
    ip_hash text,
    status text not null default 'open' check (status in ('open', 'approved', 'declined')),
    created_at integer not null,
    decided_at integer,
    share_id integer references shares(id) on delete set null,
    seen_at integer
  );
  create index access_requests_status on access_requests(status, created_at);
  create index access_requests_user on access_requests(user_id, created_at);
  create table abuse_reports (
    id integer primary key,
    share_id integer not null references shares(id) on delete cascade,
    reason text not null check (reason in ('private', 'harmful', 'other')),
    details text,
    email text,
    ip_hash text,
    status text not null default 'open' check (status in ('open', 'dismissed', 'paused', 'ended')),
    created_at integer not null,
    handled_at integer
  );
  create index abuse_reports_status on abuse_reports(status, created_at);
  create index abuse_reports_ip on abuse_reports(ip_hash, created_at);
  create table access_review_marks (
    item text primary key,
    action text not null check (action in ('keep', 'end')),
    at integer not null
  );
  `,
  `
  create table restore_requests (
    bucket_id integer not null references buckets(id) on delete cascade,
    key text not null,
    storage_class text not null,
    tier text not null,
    days integer not null,
    requested_at integer not null,
    ready_by integer not null,
    requested_by text,
    notify_email text,
    done_at integer,
    expires_at integer,
    notified_at integer,
    checked_at integer,
    primary key (bucket_id, key)
  );
  create table file_locks (
    bucket_id integer not null references buckets(id) on delete cascade,
    key text not null,
    mode text not null,
    until integer not null,
    locked_at integer not null,
    locked_by text,
    primary key (bucket_id, key)
  );
  `,
  `
  create table cost_months (
    month text primary key,
    usd real not null,
    bytes integer not null,
    updated_at integer not null
  );
  create table db_backups (
    id integer primary key,
    file text not null unique,
    size integer not null,
    created_at integer not null,
    reason text not null check (reason in ('scheduled', 'manual')),
    stored_bucket_id integer,
    stored_key text,
    store_error text
  );
  create table rebuild_drills (
    id integer primary key,
    started_at integer not null,
    finished_at integer,
    state text not null check (state in ('running', 'passed', 'differs', 'failed')),
    result text,
    error text
  );
  `,
  `
  create table webhooks (
    id integer primary key,
    url text not null,
    events text not null,
    secret_enc text not null,
    enabled integer not null default 1,
    paused_reason text,
    created_at integer not null,
    updated_at integer
  );
  create table webhook_deliveries (
    id integer primary key,
    webhook_id integer not null references webhooks(id) on delete cascade,
    event text not null,
    payload text not null,
    state text not null check (state in ('pending', 'ok', 'failed')),
    attempts integer not null default 0,
    next_at integer,
    status_code integer,
    error text,
    duration_ms integer,
    created_at integer not null,
    last_attempt_at integer
  );
  create index webhook_deliveries_hook on webhook_deliveries(webhook_id, id);
  create index webhook_deliveries_due on webhook_deliveries(state, next_at);
  create table people_groups (
    id integer primary key,
    name text not null unique collate nocase,
    created_at integer not null
  );
  create table people_group_members (
    group_id integer not null references people_groups(id) on delete cascade,
    user_id integer not null references users(id) on delete cascade,
    added_at integer not null,
    primary key (group_id, user_id)
  ) without rowid;
  create index people_group_members_user on people_group_members(user_id);
  alter table shares add column group_id integer references people_groups(id) on delete cascade;
  create index shares_group on shares(group_id);
  alter table shares add column ended_sent_at integer;
  `,
  `
  create table vaults (
    id integer primary key,
    bucket_id integer not null references buckets(id) on delete cascade,
    name text not null,
    kdf text not null,
    iterations integer not null,
    salt text not null,
    wrapped_key text not null,
    recovery_salt text not null,
    recovery_wrapped_key text not null,
    recovery_made_at integer not null,
    recovery_saved_at integer,
    created_by integer not null references users(id),
    created_at integer not null,
    updated_at integer not null
  );
  create table vault_files (
    id text primary key,
    vault_id integer not null references vaults(id) on delete cascade,
    key text not null,
    meta text not null,
    wrapped_key text not null,
    chunk_size integer not null,
    size integer not null,
    cipher_size integer not null,
    upload_id text,
    part_size integer,
    state text not null check (state in ('pending', 'ready')),
    created_at integer not null,
    completed_at integer
  );
  create index vault_files_vault on vault_files(vault_id, state, created_at);
  `,
  `
  alter table sessions add column method text;
  create table two_step_exempt (
    user_id integer primary key references users(id) on delete cascade,
    created_at integer not null,
    ended_at integer
  );
  create table two_step_reminders (
    user_id integer primary key references users(id) on delete cascade,
    sent_at integer not null
  );
  `,
  `
  create table home_layouts (
    user_id integer primary key references users(id) on delete cascade,
    tiles text not null,
    hidden text not null,
    dismissed text not null default '{}',
    updated_at integer not null
  );
  `,
  `
  alter table notification_prefs add column email integer;
  create table notification_mail (
    id integer primary key,
    user_id integer not null references users(id) on delete cascade,
    type text not null,
    payload text not null,
    dedupe text,
    created_at integer not null,
    sent_at integer
  );
  create index notification_mail_pending on notification_mail(sent_at, user_id, type);
  create index notification_mail_dedupe on notification_mail(user_id, dedupe, created_at);
  create table notification_mail_state (
    user_id integer not null references users(id) on delete cascade,
    type text not null,
    last_sent_at integer,
    retry_at integer,
    failures integer not null default 0,
    primary key (user_id, type)
  ) without rowid;
  `,
  `
  alter table albums add column hidden_at integer;
  alter table albums add column add_bucket_id integer references buckets(id) on delete set null;
  alter table albums add column add_prefix text;
  alter table albums add column adding_off_at integer;
  alter table album_links add column allow_add integer not null default 0;
  create table album_people (
    id integer primary key,
    album_id integer not null references albums(id) on delete cascade,
    user_id integer references users(id) on delete cascade,
    email text not null,
    invite_token_hash text,
    can_add integer not null default 0,
    created_by integer not null references users(id) on delete cascade,
    created_at integer not null,
    unique (album_id, email)
  );
  create index album_people_user on album_people(user_id);
  create index album_people_email on album_people(email);
  create index album_people_invite on album_people(invite_token_hash);
  create table album_contributors (
    id integer primary key,
    album_id integer not null references albums(id) on delete cascade,
    link_id integer references album_links(id) on delete set null,
    user_id integer references users(id) on delete set null,
    name text not null,
    created_at integer not null,
    last_added_at integer,
    blocked_at integer
  );
  create index album_contributors_album on album_contributors(album_id);
  alter table album_items add column contributor_id integer references album_contributors(id) on delete set null;
  create index album_items_contributor on album_items(contributor_id);
  create table album_events (
    id integer primary key,
    album_id integer not null references albums(id) on delete cascade,
    contributor_id integer not null references album_contributors(id) on delete cascade,
    count integer not null,
    note text,
    closed integer not null default 0,
    at integer not null
  );
  create index album_events_album on album_events(album_id, at);
  `,
  `
  create table photo_traits (
    bucket_id integer not null,
    key text not null,
    etag text,
    hash text,
    sharpness real,
    state text not null check (state in ('ok', 'fail', 'skip')),
    at integer not null,
    primary key (bucket_id, key),
    foreign key (bucket_id, key) references objects(bucket_id, key) on delete cascade
  ) without rowid;
  create table memory_prefs (
    user_id integer primary key references users(id) on delete cascade,
    off integer not null default 0,
    updated_at integer not null
  );
  create table hidden_memories (
    user_id integer not null references users(id) on delete cascade,
    day text not null,
    year integer not null,
    hidden_at integer not null,
    primary key (user_id, day, year)
  ) without rowid;
  update objects set meta_state = null where lat is null and (
    kind = 'video'
    or (kind = 'image' and (thumb is null or thumb in ('fail', 'none')) and (lower(name) like '%.heic' or lower(name) like '%.heif' or lower(name) like '%.avif' or lower(name) like '%.png'
      or lower(name) like '%.webp' or lower(name) like '%.tif' or lower(name) like '%.tiff' or size > 80 * 1024 * 1024))
  );
  `,
  `
  alter table file_requests add column max_total_bytes integer;
  create table blocked_addresses (
    id integer primary key,
    ip_hash text unique,
    network text unique,
    note text,
    report_id integer references abuse_reports(id) on delete set null,
    created_at integer not null,
    refused_count integer not null default 0,
    last_refused_at integer,
    check ((ip_hash is null) <> (network is null))
  );
  `,
  `
  create table storage_rules (
    id integer primary key,
    bucket_id integer not null references buckets(id) on delete cascade,
    prefix text not null,
    place text not null check (place in ('archive', 'freeze')),
    days integer not null,
    created_at integer not null,
    created_by text,
    unique (bucket_id, prefix)
  );
  create table usage_counts (
    month text not null,
    region text not null,
    kind text not null,
    count integer not null default 0,
    bytes integer not null default 0,
    usd real not null default 0,
    primary key (month, region, kind)
  ) without rowid;
  create table upload_usage (
    month text not null,
    principal text not null,
    bytes integer not null default 0,
    primary key (month, principal)
  ) without rowid;
  create table paused_deletes (
    id integer primary key,
    bucket_id integer not null references buckets(id) on delete cascade,
    user_id integer references users(id) on delete set null,
    actor text not null,
    principal text not null,
    keys text not null,
    groups text not null,
    place text not null,
    files integer not null,
    bytes integer not null,
    created_at integer not null,
    decided_at integer,
    decision text check (decision in ('approved', 'declined')),
    decided_by text,
    deleted integer
  );
  create index paused_deletes_open on paused_deletes(decided_at, created_at);
  `,
  `
  alter table vault_files add column format integer not null default 1;
  alter table vault_files add column header_size integer not null default 0;
  alter table vault_files add column renamed_at integer;
  create table zip_unpacks (
    id text primary key,
    bucket_id integer not null references buckets(id) on delete cascade,
    zip_key text not null,
    dest text not null,
    on_clash text not null check (on_clash in ('keepBoth', 'skip', 'replace')),
    state text not null check (state in ('running', 'done', 'failed', 'cancelled', 'stopped')),
    total_files integer not null,
    total_bytes integer not null,
    done_files integer not null default 0,
    done_bytes integer not null default 0,
    skipped integer not null default 0,
    renamed integer not null default 0,
    skipped_list text not null default '[]',
    current text,
    error text,
    started_by text not null,
    created_at integer not null,
    finished_at integer
  );
  create index zip_unpacks_bucket on zip_unpacks(bucket_id, created_at);
  create table update_runs (
    id integer primary key,
    state text not null check (state in ('scheduled', 'running', 'done', 'failed', 'cancelled', 'restarted')),
    run_at integer not null,
    started_at integer,
    finished_at integer,
    exit_code integer,
    output text not null default '',
    requested_by integer references users(id) on delete set null,
    created_at integer not null
  );
  create index update_runs_state on update_runs(state, run_at);
  `,
  `
  create table notification_folders (
    id integer primary key,
    user_id integer not null references users(id) on delete cascade,
    bucket_id integer not null references buckets(id) on delete cascade,
    prefix text not null,
    mode text not null check (mode in ('mute', 'always')),
    created_at integer not null,
    unique (user_id, bucket_id, prefix)
  );
  create index notification_folders_user on notification_folders(user_id, bucket_id);
  `,
  `
  alter table paused_deletes add column early integer not null default 0;
  alter table paused_deletes add column restored integer;
  create table paused_delete_early (
    paused_id integer not null references paused_deletes(id) on delete cascade,
    key text not null,
    marker text not null,
    primary key (paused_id, key)
  );
  create table move_requests (
    id integer primary key,
    bucket_id integer not null references buckets(id) on delete cascade,
    key text not null,
    kind text not null check (kind in ('bring_back', 'change')),
    place text check (place in ('ready', 'archive', 'freeze')),
    user_id integer references users(id) on delete set null,
    principal text not null,
    actor text not null,
    files integer not null,
    bytes integer not null,
    usd real not null default 0,
    note text,
    created_at integer not null,
    decided_at integer,
    decision text check (decision in ('approved', 'declined', 'cancelled')),
    decided_by text,
    result text
  );
  create index move_requests_open on move_requests(decided_at, created_at);
  create index move_requests_principal on move_requests(principal, decided_at);
  alter table vault_files add column kit_made_at integer not null default 0;
  update vault_files set kit_made_at = coalesce(
    (select v.recovery_made_at from vaults v where v.id = vault_files.vault_id and vault_files.format = 2 and vault_files.created_at >= v.recovery_made_at), 0);
  create table vault_upgrades (
    file_id text primary key references vault_files(id) on delete cascade,
    key text not null,
    wrapped_key text not null,
    chunk_size integer not null,
    cipher_size integer not null,
    header_size integer not null,
    upload_id text,
    part_size integer,
    created_at integer not null
  );
  `,
  `
  update objects set taken_at = cast(strftime('%s', datetime(taken_at / 1000, 'unixepoch', 'localtime')) as integer) * 1000
    where taken_at is not null and kind != 'video';
  `,
  `
  create index objects_class on objects(bucket_id, storage_class, key);
  `,
  `
  update objects set meta_state = null where kind = 'image' and camera is not null and taken_at is not null
    and lower(name) not like '%.heic' and lower(name) not like '%.heif' and lower(name) not like '%.avif' and lower(name) not like '%.png'
    and lower(name) not like '%.webp' and lower(name) not like '%.tif' and lower(name) not like '%.tiff';
  `,
  `
  create index objects_ready_thumb on objects(bucket_id, key) where thumb not in ('fail', 'none');
  `,
  `
  create table folder_looks (
    bucket_id integer not null references buckets(id) on delete cascade,
    prefix text not null,
    parent text not null,
    color text,
    emoji text,
    updated_at integer not null,
    primary key (bucket_id, prefix)
  ) without rowid;
  create index folder_looks_parent on folder_looks(bucket_id, parent);
  `,
  `
  create table invite_links (
    token_hash text primary key,
    share_id integer not null references shares(id) on delete cascade,
    created_at integer not null,
    expires_at integer not null,
    replaced_at integer
  ) without rowid;
  create index invite_links_share on invite_links(share_id);
  insert into invite_links (token_hash, share_id, created_at, expires_at)
    select invite_token_hash, id, created_at, cast(strftime('%s', 'now') as integer) * 1000 + 604800000 from shares where invite_token_hash is not null;
  `,
  `
  alter table buckets add column endpoint text;
  `,
];

let db: DatabaseSync | null = null;
let dbPath = "";

export function getDb(): DatabaseSync {
  const file = process.env.DREY_DB_FILE || path.join(dataDir(), "drey.db");
  if (db && dbPath === file) return db;
  db?.close();
  db = new DatabaseSync(file);
  dbPath = file;
  db.exec("pragma journal_mode = wal; pragma foreign_keys = on; pragma busy_timeout = 5000;");
  migrate(db);
  return db;
}

function migrate(d: DatabaseSync) {
  d.exec("create table if not exists schema_version (version integer not null)");
  const row = d.prepare("select version from schema_version").get() as { version: number } | undefined;
  let version = row?.version ?? 0;
  if (!row) d.prepare("insert into schema_version (version) values (0)").run();
  while (version < MIGRATIONS.length) {
    d.exec("begin");
    try {
      d.exec(MIGRATIONS[version]);
      version++;
      d.prepare("update schema_version set version = ?").run(version);
      d.exec("commit");
    } catch (err) {
      d.exec("rollback");
      throw err;
    }
  }
}

export function closeDb() {
  db?.close();
  db = null;
  dbPath = "";
}

export function tx<T>(fn: () => T): T {
  const d = getDb();
  d.exec("begin immediate");
  try {
    const out = fn();
    d.exec("commit");
    return out;
  } catch (err) {
    d.exec("rollback");
    throw err;
  }
}

export function getMeta(key: string): string | null {
  const row = getDb().prepare("select value from meta where key = ?").get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setMeta(key: string, value: string) {
  getDb().prepare("insert into meta (key, value) values (?, ?) on conflict(key) do update set value = excluded.value").run(key, value);
}

export const now = () => Date.now();
