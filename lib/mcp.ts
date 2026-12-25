import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type {
  CandidateDecision,
  CandidateListItem,
  CandidateStatus,
  DateConfidence,
  DateResolutionSource,
  DeskAttestation,
  DeskMeta,
  DeskPost,
  DeskPostDetail,
  DeskPostListItem,
  DeskPostStatus,
  DeskPostUpdate,
  DeskSections,
  DeskUser,
  KpjmdLiveResult,
  CorrectContentResult,
  CorrectTitleResult,
  FeedResponse,
  InjuryEntity,
  InjuryPost,
  InjuryUpdate,
  LintResult,
  ListPostsFilters,
  MdReview,
  MdReviewStatus,
  PostStatus,
  PublishResult,
  ThreadDetail,
  ThreadListItem,
} from './types';
import { listAllThreadPages, type ThreadFilters, type ThreadPage } from './thread-paging';
import type {
  LedgerBaseRate,
  LedgerCorrection,
  LedgerDraftInput,
  LedgerEntryDetail,
  LedgerExport,
  LedgerForecast,
  LedgerLinkageResult,
  LedgerProposal,
  LedgerPublishResult,
  LedgerResolution,
  ReplyProposal,
} from './ledger-types';
import type { CtaClickSummary, ManualMetric, MetricSnapshot } from './metrics-summary';
import type { CtaLink } from './cta-click';
import type { CorrectPublishedBody } from './desk-correction';

const WEB_MCP_URL = process.env.WEB_MCP_URL!;
const MCP_AUTH_SECRET = process.env.MCP_AUTH_SECRET;

async function callMCPTool<T>(toolName: string, args: Record<string, unknown>): Promise<T> {
  const transport = new StreamableHTTPClientTransport(new URL(WEB_MCP_URL), {
    requestInit: MCP_AUTH_SECRET
      ? { headers: { Authorization: `Bearer ${MCP_AUTH_SECRET}` } }
      : undefined,
  });
  const client = new Client({ name: 'sidelineiq-frontend', version: '1.0.0' });
  try {
    await client.connect(transport);
    const result = await client.callTool({ name: toolName, arguments: args });
    if (result.isError) {
      const text = (result.content as Array<{ type: string; text: string }>)[0]?.text ?? 'Unknown MCP error';
      throw new Error(text);
    }
    const text = (result.content as Array<{ type: string; text: string }>)[0]?.text;
    return JSON.parse(text) as T;
  } finally {
    await client.close().catch(() => {});
  }
}

export async function listPosts(filters: ListPostsFilters = {}): Promise<FeedResponse> {
  const args: Record<string, unknown> = {};
  if (filters.sport) args.sport = filters.sport;
  if (filters.content_type) args.content_type = filters.content_type;
  if (filters.status) args.status = filters.status;
  if (filters.athlete_name) args.athlete_name = filters.athlete_name;
  if (filters.limit !== undefined) args.limit = filters.limit;
  if (filters.offset !== undefined) args.offset = filters.offset;
  return callMCPTool<FeedResponse>('web_list_posts', args);
}

// ── Injury Desk promotion candidates (Phase 1) ───────────────────────────────

export async function listCandidates(status?: CandidateStatus): Promise<CandidateListItem[]> {
  const args: Record<string, unknown> = {};
  if (status) args.status = status;
  const result = await callMCPTool<{ candidates: CandidateListItem[] }>('web_list_candidates', args);
  return result.candidates;
}

export async function decideCandidate(
  candidateId: string,
  decision: CandidateDecision,
  decidedBy = 'md',
): Promise<{ candidate: CandidateListItem }> {
  return callMCPTool<{ candidate: CandidateListItem }>('web_decide_candidate', {
    candidate_id: candidateId,
    decision,
    decided_by: decidedBy,
  });
}

/**
 * null ONLY when the server says the post does not exist. A failed read throws,
 * because public pages are cached for days: an outage returned as null would be
 * stored as a 404 for a real article. On a throw, the last good page is kept.
 */
export async function getPostBySlug(slug: string): Promise<InjuryPost | null> {
  try {
    return await callMCPTool<InjuryPost>('web_get_post_by_slug', { slug });
  } catch (err) {
    if (err instanceof Error && /^Error: Post with slug .* not found/.test(err.message)) return null;
    throw err;
  }
}

export async function listMdReviews(status?: MdReviewStatus): Promise<MdReview[]> {
  const args: Record<string, unknown> = {};
  if (status) args.status = status;
  const result = await callMCPTool<{ reviews: MdReview[] }>('web_list_md_reviews', args);
  return result.reviews;
}

export async function approveInjuryPost(postId: string) {
  return callMCPTool<{ approved: boolean; post: InjuryPost }>(
    'web_approve_injury_post',
    { post_id: postId },
  );
}

/**
 * Hard delete. NOT the reject path any more — see rejectInjuryPost. Kept for
 * genuine deletions, which is what it was always meant for.
 */
export async function deleteInjuryPost(postId: string) {
  return callMCPTool<{ deleted: boolean; post_id: string }>(
    'web_delete_injury_post',
    { post_id: postId },
  );
}

export interface RejectPostResult {
  post_id: string;
  review_id: string | null;
  /**
   * False when the post was not PENDING_REVIEW — an already-live post whose
   * review row was created with preserve_status. The review is still closed and
   * the post is deliberately untouched. The UI must say so rather than let the
   * MD believe live content was retracted.
   */
  post_updated: boolean;
  post_status: PostStatus;
  review_status: MdReviewStatus | null;
  entity_links_cleared: { canonical: number; updates: number };
}

/**
 * Reject a post: the row survives as REJECTED and its review row is closed.
 *
 * Replaces deleteInjuryPost on this path. The delete was destroying the only
 * record that an MD had looked at the story and said no, which is why the agent
 * re-filed it every 6h forever.
 *
 * Void the thread BEFORE calling this — it clears the entity links, after which
 * the entity cannot be found from the post id.
 */
export async function rejectInjuryPost(input: {
  post_id?: string;
  review_id?: string;
  reason?: string;
  rejected_by: string;
}): Promise<RejectPostResult> {
  return callMCPTool<RejectPostResult>('web_reject_injury_post', { ...input });
}

export async function updateMdReview(
  id: string,
  status: 'APPROVED' | 'REJECTED',
  reviewerNotes?: string,
): Promise<MdReview & { post_updated: boolean }> {
  const args: Record<string, unknown> = { id, status };
  if (reviewerNotes) args.reviewer_notes = reviewerNotes;
  return callMCPTool<MdReview & { post_updated: boolean }>('web_update_md_review', args);
}

// ── Auth / identity (Phase 2 foundation) ─────────────────────────────────────
// These back the NextAuth MCP-proxied adapter (lib/auth-adapter.ts) so the
// frontend never touches Neon directly. The users + verification_token tables
// are owned by the mcp repo (migration 012_auth.sql).

export interface VerificationTokenRecord {
  identifier: string;
  token: string;
  expires: string; // ISO 8601
}

export async function getUser(id: string): Promise<DeskUser | null> {
  const result = await callMCPTool<{ user: DeskUser | null }>('web_get_user', {
    user_id: id,
  });
  return result.user;
}

export async function getUserByEmail(email: string): Promise<DeskUser | null> {
  const result = await callMCPTool<{ user: DeskUser | null }>('web_get_user_by_email', {
    email,
  });
  return result.user;
}

export async function createVerificationToken(
  input: VerificationTokenRecord,
): Promise<VerificationTokenRecord> {
  const result = await callMCPTool<{ verification_token: VerificationTokenRecord }>(
    'web_create_verification_token',
    { identifier: input.identifier, token: input.token, expires: input.expires },
  );
  return result.verification_token;
}

export async function useVerificationToken(
  identifier: string,
  token: string,
): Promise<VerificationTokenRecord | null> {
  const result = await callMCPTool<{ verification_token: VerificationTokenRecord | null }>(
    'web_use_verification_token',
    { identifier, token },
  );
  return result.verification_token;
}

// ── Injury Desk (Phase 2E) ───────────────────────────────────────────────────
// Tier 2 physician editorial tools. Every desk_* call MUST originate in a
// server-side route handler that sources reviewer_user_id / author_id /
// edited_by from the NextAuth session (session.user.id) — never the request
// body. The browser never holds WEB_MCP_URL.

export async function deskList(
  status?: DeskPostStatus,
  limit?: number,
): Promise<DeskPostListItem[]> {
  const args: Record<string, unknown> = {};
  if (status) args.status = status;
  if (limit !== undefined) args.limit = limit;
  const result = await callMCPTool<{ posts: DeskPostListItem[] }>('desk_list', args);
  return result.posts;
}

export async function deskGet(deskPostId: string): Promise<DeskPostDetail> {
  return callMCPTool<DeskPostDetail>('desk_get', { desk_post_id: deskPostId });
}

export interface CreateDraftInput {
  candidate_id: string;
  author_id: string;
  title: string;
  sections: DeskSections;
  meta?: DeskMeta;
  draft_json?: unknown;
  source_attribution?: unknown;
  disclaimer_present?: boolean;
}

export async function deskCreateDraft(input: CreateDraftInput): Promise<DeskPost> {
  const result = await callMCPTool<{ post: DeskPost }>('desk_create_draft', { ...input });
  return result.post;
}

export interface UpdateDraftInput {
  desk_post_id: string;
  edited_by: string;
  // Partial: the editor autosaves the section being typed in, so an omitted key
  // keeps its stored value. markdown_body is NOT an input — the server derives
  // it from sections so the body can never disagree with what was attested.
  sections?: Partial<DeskSections>;
  meta?: DeskMeta;
  title?: string;
  draft_json?: unknown;
  source_attribution?: unknown;
  disclaimer_present?: boolean;
  edit_diff?: unknown;
}

export async function deskUpdateDraft(input: UpdateDraftInput): Promise<DeskPost> {
  const result = await callMCPTool<{ post: DeskPost }>('desk_update_draft', { ...input });
  return result.post;
}

export async function deskLint(deskPostId: string): Promise<LintResult> {
  return callMCPTool<LintResult>('desk_lint', { desk_post_id: deskPostId });
}

export interface AttestInput {
  desk_post_id: string;
  reviewer_user_id: string;
  reviewed_source_reports: boolean;
  edited_for_accuracy: boolean;
  framing_confirmed: boolean;
  ip?: string;
}

export async function deskAttest(input: AttestInput): Promise<DeskAttestation> {
  const result = await callMCPTool<{ attestation: DeskAttestation }>('desk_attest', { ...input });
  return result.attestation;
}

// A blocked publish is a SUCCESSFUL call ({published:false, gate}) — do NOT
// treat it as an error; the route handler maps published:false to HTTP 422.
export async function deskPublish(
  deskPostId: string,
  reviewerUserId: string,
): Promise<PublishResult> {
  return callMCPTool<PublishResult>('desk_publish', {
    desk_post_id: deskPostId,
    reviewer_user_id: reviewerUserId,
  });
}

export async function deskRetract(
  deskPostId: string,
  reviewerUserId: string,
): Promise<{ post: DeskPost }> {
  return callMCPTool<{ post: DeskPost }>('desk_retract', {
    desk_post_id: deskPostId,
    reviewer_user_id: reviewerUserId,
  });
}

export interface CorrectTitleInput {
  desk_post_id: string;
  reviewer_user_id: string;
  title: string;
  reason: string;
  reviewed_source_reports: boolean;
  edited_for_accuracy: boolean;
  framing_confirmed: boolean;
}

// Correct a PUBLISHED post's title (mcp desk_correct_title). Re-attests the new
// content hash; the keys must match the tool's strict schema exactly.
export async function deskCorrectTitle(input: CorrectTitleInput): Promise<CorrectTitleResult> {
  return callMCPTool<CorrectTitleResult>('desk_correct_title', { ...input });
}

export interface CorrectContentInput extends CorrectPublishedBody {
  desk_post_id: string;
  reviewer_user_id: string;
}

// Correct a small error in a PUBLISHED post's sections or prose meta (mcp
// desk_correct_published). Re-attests; size-capped and re-linted server-side.
export async function deskCorrectPublished(input: CorrectContentInput): Promise<CorrectContentResult> {
  return callMCPTool<CorrectContentResult>('desk_correct_published', { ...input });
}

// Verify the post is actually live on kpjmd.com and record it. The fetch and
// the DB write both happen MCP-side on purpose: a route that fetched here and
// then called a "record it" tool could be bypassed with a fabricated result,
// making the confirmation worth no more than the checkbox it replaces.
//
// Like deskPublish, a failed check is a SUCCESSFUL call ({check:{ok:false}}).
export async function deskConfirmKpjmdLive(
  deskPostId: string,
  reviewerUserId: string,
): Promise<KpjmdLiveResult> {
  return callMCPTool<KpjmdLiveResult>('desk_confirm_kpjmd_live', {
    desk_post_id: deskPostId,
    reviewer_user_id: reviewerUserId,
  });
}

// ── Return Watch (mcp migration 015) ──────────────────────────────────────

export async function deskListUpdates(deskPostId: string): Promise<DeskPostUpdate[]> {
  const result = await callMCPTool<{ updates: DeskPostUpdate[] }>('desk_list_updates', {
    desk_post_id: deskPostId,
  });
  return result.updates;
}

export interface AppendUpdateInput {
  desk_post_id: string;
  author_id: string;
  headline: string;
  markdown_body: string;
  occurred_at: string;
  candidate_id?: string;
}

export async function deskAppendUpdate(input: AppendUpdateInput): Promise<DeskPostUpdate> {
  const result = await callMCPTool<{ update: DeskPostUpdate }>('desk_append_update', { ...input });
  return result.update;
}

// ── Read tools backing the Injury Desk context panels (mcp PR A) ─────────────
// These degrade gracefully (null / empty) so the context route still returns if
// PR A is mid-deploy.

export async function getEntity(entityId: string): Promise<InjuryEntity | null> {
  try {
    const result = await callMCPTool<{ entity: InjuryEntity }>('web_get_entity', {
      entity_id: entityId,
    });
    return result.entity;
  } catch {
    return null;
  }
}

// The entity a post belongs to — as its canonical post OR via an injury_updates
// link. Used by the reject route to find the thread BEFORE deleting the post:
// both FKs are ON DELETE SET NULL, so after the delete the linkage is gone and
// the thread can no longer be found from the post id.
export async function getEntityForPost(postId: string): Promise<InjuryEntity | null> {
  try {
    const result = await callMCPTool<{ entity: InjuryEntity | null }>('web_get_entity_for_post', {
      post_id: postId,
    });
    return result.entity;
  } catch {
    return null;
  }
}

export async function getPostById(postId: string): Promise<InjuryPost | null> {
  try {
    return await callMCPTool<InjuryPost>('web_get_post', { post_id: postId });
  } catch {
    return null;
  }
}

export async function listInjuryUpdates(entityId: string): Promise<InjuryUpdate[]> {
  try {
    const result = await callMCPTool<{ updates: InjuryUpdate[] }>('web_list_injury_updates', {
      entity_id: entityId,
    });
    return result.updates;
  } catch {
    return [];
  }
}

// ── Injury threads (Managed Session layer, mcp migration 014) ────────────────
// Read tools power the MD dashboard "Threads" tab; write tools (update_dates,
// close) are invoked only from server-side /api/admin/threads/* handlers.

// Every matching thread, paged — or a thrown ThreadListTruncatedError. There is
// deliberately no single-page variant: the one that existed took the server's
// default limit of 100 and handed back a short list that looked complete.
export async function listThreads(filters: ThreadFilters = {}): Promise<ThreadListItem[]> {
  return listAllThreadPages(
    (args) => callMCPTool<ThreadPage>('web_list_threads', args),
    filters,
  );
}

export async function getThread(entityId: string): Promise<ThreadDetail> {
  return callMCPTool<ThreadDetail>('web_thread_get', { entity_id: entityId });
}

export interface UpdateThreadDatesInput {
  entity_id: string;
  /** MD identity from the auth gate, for the re-anchor audit row. */
  updated_by?: string;
  injury_date?: string;
  injury_date_confidence?: DateConfidence;
  surgery_date?: string;
  surgery_confirmed?: boolean;
  date_resolution_sources?: DateResolutionSource[];
  needs_date_review?: boolean;
}

export async function updateThreadDates(
  input: UpdateThreadDatesInput,
): Promise<{ entity: InjuryEntity }> {
  return callMCPTool<{ entity: InjuryEntity }>('web_thread_update_dates', { ...input });
}

export async function closeThread(input: {
  entity_id: string;
  actual_return_date?: string;
  // VOID retracts a thread that should never have existed. It writes no
  // accuracy_record (mcp migration 020) — never use it for an athlete who
  // actually returned, and never pass actual_return_date alongside it (the
  // tool rejects that combination rather than ignoring the field).
  outcome?: 'RESOLVED' | 'RETIRED' | 'VOID';
  closed_by?: string;
  void_reason?: string;
}): Promise<{ entity: InjuryEntity }> {
  return callMCPTool<{ entity: InjuryEntity }>('web_thread_close', { ...input });
}

/**
 * Undo a close. The only way back from RESOLVED or RETIRED — mcp had no path
 * that set status to ACTIVE at all until the return detector made a machine
 * capable of closing the wrong thread. Clears actual_return_date,
 * return_source, returned_at, closed_at and accuracy_record; refuses VOID.
 */
export async function reopenThread(input: {
  entity_id: string;
  reopened_by: string;
  reason: string;
}): Promise<{ entity: InjuryEntity; previous_status: string }> {
  return callMCPTool<{ entity: InjuryEntity; previous_status: string }>('web_thread_reopen', {
    ...input,
  });
}

// ── Baseline metrics (monetization plan Phase 0.3, mcp migration 024) ────────
// Follower counts are written by the agents' daily snapshot loop; the frontend
// only reads them, records the monthly web numbers typed in from the Vercel
// dashboard, and counts AequOs link clicks from the /go/aequos redirect.

export async function listMetricSnapshots(since?: string): Promise<MetricSnapshot[]> {
  const result = await callMCPTool<{ snapshots: MetricSnapshot[] }>(
    'web_list_metric_snapshots',
    since ? { since } : {},
  );
  return result.snapshots;
}

export async function recordManualMetric(input: {
  metric: ManualMetric;
  value: number;
  day?: string;
  /** MD identity from the auth gate, stored beside the value. */
  recorded_by: string;
}): Promise<MetricSnapshot> {
  const args: Record<string, unknown> = {
    metric: input.metric,
    value: input.value,
    source: 'manual',
    detail: { recorded_by: input.recorded_by },
  };
  if (input.day) args.day = input.day;
  return callMCPTool<MetricSnapshot>('web_record_metric_snapshot', args);
}

export async function listCtaClicks(since?: string): Promise<CtaClickSummary> {
  return callMCPTool<CtaClickSummary>('web_list_cta_clicks', since ? { since } : {});
}

export async function incrementCtaClick(postSlug: string, link: CtaLink): Promise<{ counted: boolean }> {
  return callMCPTool<{ counted: boolean }>('web_increment_cta_click', { post_slug: postSlug, link });
}

// ── Prognosis Ledger (mcp migrations 026/027) ─────────────────────────────
//
// Every input is .strict(): an undefined key is dropped before the call
// (`defined`) because an unknown or undefined-valued key fails the WHOLE call.

function defined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Partial<T>;
}

export async function listLedgerBaseRates(): Promise<LedgerBaseRate[]> {
  const result = await callMCPTool<{ base_rates: LedgerBaseRate[] }>('web_list_ledger_base_rates', {});
  return result.base_rates;
}

export async function createLedgerDraft(
  input: LedgerDraftInput & { created_by: string; parent_entry_id?: string | null },
): Promise<LedgerForecast> {
  const result = await callMCPTool<{ draft: LedgerForecast }>('web_create_ledger_draft', defined({ ...input }));
  return result.draft;
}

export async function updateLedgerDraft(
  input: Partial<LedgerDraftInput> & { draft_id: string; edited_by: string },
): Promise<LedgerForecast> {
  const result = await callMCPTool<{ draft: LedgerForecast }>('web_update_ledger_draft', defined({ ...input }));
  return result.draft;
}

export async function deleteLedgerDraft(draftId: string, reviewerUserId: string): Promise<{ deleted: boolean }> {
  return callMCPTool<{ deleted: boolean }>('web_delete_ledger_draft', { draft_id: draftId, reviewer_user_id: reviewerUserId });
}

// THE CONFIRMATION STEP. A blocked publish is a SUCCESSFUL call
// ({published:false, gate}) — the route maps it to HTTP 422, never to an error.
export async function publishLedgerForecast(draftId: string, reviewerUserId: string): Promise<LedgerPublishResult> {
  return callMCPTool<LedgerPublishResult>('web_publish_ledger_forecast', {
    draft_id: draftId,
    reviewer_user_id: reviewerUserId,
  });
}

export async function getLedgerForecast(forecastId: string): Promise<LedgerForecast> {
  const result = await callMCPTool<{ forecast: LedgerForecast }>('web_get_ledger_forecast', { forecast_id: forecastId });
  return result.forecast;
}

/** null when the entry does not exist or is not yet published (the mcp 404s both). */
export async function getLedgerEntry(entryId: string): Promise<LedgerEntryDetail | null> {
  try {
    return await callMCPTool<LedgerEntryDetail>('web_get_ledger_entry', { entry_id: entryId });
  } catch (err) {
    if (err instanceof Error && /not found/i.test(err.message)) return null;
    throw err;
  }
}

/**
 * The whole published ledger in one read — what every public ledger page
 * renders from. Published forecasts only and no proposals, by the tool's own
 * query; lib/ledger-public.ts filters again regardless.
 */
export async function exportLedger(): Promise<LedgerExport> {
  return callMCPTool<LedgerExport>('web_export_ledger', {});
}

export async function listLedgerEntries(opts: { include_drafts?: boolean; season?: number | null; limit?: number; offset?: number } = {}): Promise<LedgerForecast[]> {
  const result = await callMCPTool<{ forecasts: LedgerForecast[] }>('web_list_ledger_entries', defined({ ...opts }));
  return result.forecasts;
}

export async function listReplyProposals(decision: ReplyProposal['decision'] | null = 'pending'): Promise<ReplyProposal[]> {
  const result = await callMCPTool<{ proposals: ReplyProposal[] }>('web_list_reply_proposals', { decision });
  return result.proposals;
}

/** 027: the MD approves (with the final wording, if edited) or discards. 'posted' is not a decision a caller can make. */
export async function decideReply(input: {
  proposal_id: string;
  reviewer_user_id: string;
  decision: 'approved' | 'discarded';
  approved_text?: string | null;
  note?: string | null;
}): Promise<ReplyProposal> {
  const result = await callMCPTool<{ proposal: ReplyProposal }>('web_decide_reply', defined({ ...input }));
  return result.proposal;
}

// ── Stage 3: resolutions, corrections, linkage ─────────────────────────

/** Proposals the ingest filed. `decision` null lists pending (the mcp default). */
export async function listLedgerProposals(opts: { decision?: LedgerProposal['decision'] | null; entry_id?: string | null } = {}): Promise<LedgerProposal[]> {
  const result = await callMCPTool<{ proposals: LedgerProposal[] }>('web_list_ledger_proposals', defined({ ...opts }));
  return result.proposals;
}

export async function listLedgerResolutions(opts: { entry_id?: string | null; status?: LedgerResolution['status'] | null } = {}): Promise<LedgerResolution[]> {
  const result = await callMCPTool<{ resolutions: LedgerResolution[] }>('web_list_ledger_resolutions', defined({ ...opts }));
  return result.resolutions;
}

/**
 * THE RESOLUTION CONFIRMATION. Confirm locks the resolution row (it is never
 * revised) and records who and when; reject leaves the field open. The mcp
 * re-derives the role from the users table.
 */
export async function decideLedgerProposal(input: {
  proposal_id: string;
  reviewer_user_id: string;
  decision: 'confirmed' | 'rejected';
  note?: string | null;
}): Promise<{ proposal: LedgerProposal; resolution: LedgerResolution | null }> {
  return callMCPTool<{ proposal: LedgerProposal; resolution: LedgerResolution | null }>('web_decide_ledger_proposal', defined({ ...input }));
}

/** Append-only clerical correction; never edits a forecast row. */
export async function recordLedgerCorrection(input: {
  entry_id: string;
  field: string;
  old_value?: string | null;
  new_value?: string | null;
  note: string;
  corrected_by: string;
}): Promise<LedgerCorrection> {
  const result = await callMCPTool<{ correction: LedgerCorrection }>('web_record_ledger_correction', defined({ ...input }));
  return result.correction;
}

/** 028: set-once linkage ids on every published version; files a correction row too. */
export async function recordLedgerLinkage(input: {
  entry_id: string;
  reviewer_user_id: string;
  espn_athlete_id: string;
  gsis_id: string;
  pfr_id: string;
  nflverse_team?: string | null;
  season?: number | null;
  note?: string | null;
}): Promise<LedgerLinkageResult> {
  return callMCPTool<LedgerLinkageResult>('web_record_ledger_linkage', defined({ ...input }));
}

export interface PlayerResolution {
  resolved: boolean;
  player:
    | (Record<string, unknown> & {
        id?: string;
        name?: string;
        espn_athlete_id?: string | null;
        confidence?: 'exact' | 'normalized' | 'ambiguous' | string;
        current_team_name?: string | null;
        current_team_abbreviation?: string | null;
        position?: string | null;
      })
    | null;
}

/** web_resolve_player by name; `confidence: 'ambiguous'` means two rostered athletes share it — treat as unresolved. */
export async function resolvePlayer(name: string, sport: 'NFL' = 'NFL'): Promise<PlayerResolution> {
  return callMCPTool<PlayerResolution>('web_resolve_player', { name, sport });
}

/** One row of the base-rate sheet (spec "Base-rate sheet"); the physician enters these. Upsert by row_key. */
export interface BaseRateInput {
  row_key: string;
  injury_type: string;
  strength: LedgerBaseRate['strength'];
  source_rank?: number | null;
  sources?: string | null;
  n?: number | null;
  year_range?: string | null;
  f1_ir?: number | null;
  f2_next?: number | null;
  f3_4wk?: number | null;
  f5_reinjury?: number | null;
  f4_point?: number | null;
  f4_low?: number | null;
  f4_high?: number | null;
  notes?: string | null;
  updated_by: string;
}

export async function upsertLedgerBaseRate(input: BaseRateInput): Promise<LedgerBaseRate> {
  const result = await callMCPTool<{ base_rate: LedgerBaseRate }>('web_upsert_ledger_base_rate', defined({ ...input }));
  return result.base_rate;
}
