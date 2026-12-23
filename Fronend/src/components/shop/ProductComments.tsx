import { useSuspenseQuery, useQueryClient, queryOptions } from "@tanstack/react-query";
import { MessageCircle, Star, CornerDownLeft, Flag, MoreVertical } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getProductComments, createProductComment, reportProductComment } from "@/lib/shop/api";
import { Button } from "@/components/ui/button";
import type { ProductComment } from "@/lib/shop/types";
import { useAuth } from "@/hooks/use-auth";

const commentsQueryOptions = (id: number) =>
  queryOptions({
    queryKey: ["products", "comments", id],
    queryFn: () => getProductComments({ data: { productId: id } }),
  });

export function ProductComments({ productId }: { productId: number }) {
  const qc = useQueryClient();
  const { data: comments } = useSuspenseQuery(commentsQueryOptions(productId));
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const [text, setText] = useState("");
  const commentInputRef = useRef<HTMLTextAreaElement>(null);
  const [rate, setRate] = useState(0);
  const [replyTo, setReplyTo] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const approvedComments = comments.filter((comment) => comment.is_approved || comment.is_deleted);
  const visibleApprovedCount = approvedComments.filter((comment) => comment.is_approved && !comment.is_deleted).length;
  const topLevel = approvedComments.filter((c) => !c.parent);
  const ratedComments = approvedComments.filter((c) => !c.is_deleted && c.is_approved && !c.parent && c.rate != null && Number.isFinite(c.rate) && c.rate >= 1 && c.rate <= 5);
  const totalRatings = ratedComments.length;
  const avgRate =
    totalRatings > 0 ? ratedComments.reduce((sum, c) => sum + (c.rate ?? 0), 0) / totalRatings : 0;
  const ratingCounts = [5, 4, 3, 2, 1].map((rating) => ({
    rating,
    count: ratedComments.filter((c) => Math.round(c.rate ?? 0) === rating).length,
  }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || !isAuthenticated) return;
    setError("");
    setSuccess("");
    setSubmitting(true);
    try {
      await createProductComment({
        data: { product: productId, text: text.trim(), rate: replyTo || rate === 0 ? null : rate, parent: replyTo },
      });
      setText("");
      setRate(0);
      setReplyTo(null);
      await qc.invalidateQueries({ queryKey: ["products", "comments", productId] });
      setSuccess("نظر شما ثبت شد و پس از بررسی نمایش داده می‌شود.");
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "ثبت نظر انجام نشد. لطفاً دوباره تلاش کنید.");
    } finally {
      setSubmitting(false);
    }
  };

  const formatDate = (d: string) =>
    new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium" }).format(new Date(d));

  const handleReply = (commentId: number) => {
    setReplyTo(commentId);
    requestAnimationFrame(() => {
      commentInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      commentInputRef.current?.focus({ preventScroll: true });
    });
  };

  return (
    <section id="comments" className="mt-16 border-t border-border pt-12" dir="rtl">
      <div className="mb-8 flex items-center gap-2 text-xl font-bold">
        <MessageCircle className="h-5 w-5" />
        <h2>نظرات و امتیازها ({visibleApprovedCount})</h2>
      </div>

      <div className="mb-10 border-y border-border py-7">
        <div className="grid gap-8 md:grid-cols-[180px_minmax(280px,1fr)_180px] md:items-center">
          <div className="flex flex-col items-center justify-center text-center md:order-3">
            {avgRate > 0 ? (
              <>
                <div className="text-5xl font-semibold tracking-tight text-foreground">{avgRate.toFixed(1)}</div>
                <Stars value={avgRate} size="lg" />
                <div className="mt-2 text-sm text-muted-foreground">
                  {new Intl.NumberFormat("fa-IR").format(totalRatings)} نظر
                </div>
              </>
            ) : (
              <>
                <div className="text-5xl font-semibold tracking-tight text-foreground">۰.۰</div>
                <Stars value={0} size="lg" />
                <div className="mt-2 text-sm text-muted-foreground">هنوز نظری ثبت نشده</div>
              </>
            )}
          </div>

          <div className="space-y-2 md:order-2">
            {ratingCounts.map(({ rating, count }) => {
              const percent = totalRatings > 0 ? Math.round((count / totalRatings) * 100) : 0;
              return (
                <div key={rating} className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span className="w-4 shrink-0 text-center">{rating}</span>
                  <Star className="h-3.5 w-3.5 shrink-0 fill-gray-400 text-gray-400" />
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-green-500 transition-all" style={{ width: `${percent}%` }} />
                  </div>
                  <span className="w-9 text-left tabular-nums">{percent}٪</span>
                </div>
              );
            })}
          </div>

          <div className="flex justify-center md:order-1">
            <Button
              type="button"
              variant="default"
              className="rounded-none px-6"
              onClick={() => document.getElementById("product-comment-form")?.scrollIntoView({ behavior: "smooth", block: "center" })}
            >
              نوشتن نظر
            </Button>
          </div>
        </div>
      </div>

      <form id="product-comment-form" onSubmit={submit} className="mt-6">
        {replyTo && (
          <div className="mb-2 flex items-center justify-between rounded-md bg-secondary px-3 py-2 text-xs">
            <span>در حال پاسخ به نظر #{replyTo}</span>
            <button type="button" onClick={() => setReplyTo(null)} className="text-primary hover:underline">
              انصراف
            </button>
          </div>
        )}
        {!replyTo && (
          <div className="mb-3 flex items-center gap-2">
            <span className="text-sm text-muted-foreground">امتیاز شما:</span>
            <div className="flex items-center gap-1">
              <div className="flex flex-row-reverse items-center">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" onClick={() => setRate(n)} aria-label={`${n} ستاره`} className="p-1">
                    <Star className={`h-5 w-5 transition ${n <= rate ? "fill-yellow-400 text-yellow-400" : "text-muted-foreground"}`} />
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setRate(0)}
                disabled={rate === 0}
                className="mr-1 px-2 py-1 text-xs text-muted-foreground hover:text-foreground disabled:cursor-default disabled:opacity-40"
                aria-label="لغو امتیاز"
              >
                لغو
              </button>
            </div>
          </div>
        )}
        {authLoading ? (
          <p className="mb-3 text-sm text-muted-foreground">در حال بررسی وضعیت ورود...</p>
        ) : !isAuthenticated ? (
          <div className="mb-4 rounded-lg border border-border bg-secondary/40 p-4 text-sm text-muted-foreground">
            برای ثبت نظر یا پاسخ، ابتدا <a href="/login" className="font-medium text-primary hover:underline">وارد حساب کاربری</a> شوید.
          </div>
        ) : null}
        <textarea
          ref={commentInputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="نظرتان را درباره این محصول بنویسید..."
          rows={4}
          maxLength={500}
          disabled={!isAuthenticated || authLoading || submitting}
          className="w-full resize-y rounded-md border border-input bg-background p-3 text-sm outline-none focus-visible:ring-1 focus-visible:ring-ring"
        />
        <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
          <span>{text.length.toLocaleString("fa-IR")} از ۵۰۰ نویسه</span>
          <span>ثبت نظر فقط برای کاربران واردشده امکان‌پذیر است.</span>
        </div>
        {error && <p role="alert" className="mt-3 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
        {success && <p role="status" className="mt-3 rounded-md bg-green-500/10 px-3 py-2 text-sm text-green-700 dark:text-green-400">{success}</p>}
        <div className="mt-3 flex justify-end">
          <Button type="submit" size="sm" disabled={submitting || !text.trim() || !isAuthenticated || authLoading}>
            {submitting ? "در حال ارسال..." : "ثبت نظر"}
          </Button>
        </div>
      </form>

      <div className="mt-8 space-y-6">
        {topLevel.length === 0 ? (
          <p className="text-sm text-muted-foreground">هنوز نظری ثبت نشده.</p>
        ) : (
          topLevel.map((comment) => (
            <ProductCommentThread
              key={comment.id}
              comment={comment}
              comments={approvedComments}
              formatDate={formatDate}
              onReply={handleReply}
              isAuthenticated={isAuthenticated}
            />
          ))
        )}
      </div>
    </section>
  );
}

function Stars({ value, size = "sm" }: { value: number; size?: "sm" | "lg" }) {
  const starSize = size === "lg" ? "h-5 w-5" : "h-4 w-4";
  const safeValue = Math.max(0, Math.min(5, value));
  return (
    <div className="flex flex-row-reverse items-center">
      {[1, 2, 3, 4, 5].map((n) => {
        const fill = Math.max(0, Math.min(1, safeValue - (n - 1)));
        return (
          <span key={n} className="relative inline-block">
            <Star className={`${starSize} text-muted-foreground/30`} />
            <span className="absolute inset-0 overflow-hidden" style={{ clipPath: `inset(0 ${100 - fill * 100}% 0 0)` }} aria-hidden="true">
              <Star className={`${starSize} fill-yellow-400 text-yellow-400`} />
            </span>
          </span>
        );
      })}
    </div>
  );
}

function flattenProductCommentReplies(comment: ProductComment, allComments: ProductComment[]): ProductComment[] {
  const replies: ProductComment[] = [];
  const collect = (parentId: number) => {
    const children = allComments.filter((item) => item.parent === parentId);
    for (const child of children) {
      if (child.is_approved && !child.is_deleted && child.status !== "pending" && child.status !== "rejected") {
        replies.push(child);
      }
      collect(child.id);
    }
  };
  collect(comment.id);
  return replies.sort((a, b) =>
    new Date(a.create_date).getTime() - new Date(b.create_date).getTime() || a.id - b.id
  );
}

function ProductCommentThread({
  comment,
  comments,
  formatDate,
  onReply,
  isAuthenticated,
}: {
  comment: ProductComment;
  comments: ProductComment[];
  formatDate: (d: string) => string;
  onReply: (id: number) => void;
  isAuthenticated: boolean;
}) {
  const replies = flattenProductCommentReplies(comment, comments);
  const [expanded, setExpanded] = useState(false);
  const [visibleCount, setVisibleCount] = useState(3);
  const visibleReplies = replies.slice(0, visibleCount);

  return (
    <div className="space-y-3">
      <CommentItem c={comment} onReply={() => onReply(comment.id)} formatDate={formatDate} isAuthenticated={isAuthenticated} />
      {replies.length > 0 && (
        <div className="mr-8">
          {!expanded ? (
            <button type="button" onClick={() => setExpanded(true)} className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground">
              نمایش پاسخ‌ها ({replies.length.toLocaleString("fa-IR")})
            </button>
          ) : (
            <div className="space-y-3">
              {visibleReplies.map((reply) => (
                <CommentItem key={reply.id} c={reply} onReply={() => onReply(reply.id)} formatDate={formatDate} isReply isAuthenticated={isAuthenticated} />
              ))}
              <div className="flex flex-wrap items-center gap-4">
                {visibleCount < replies.length && (
                  <button type="button" onClick={() => setVisibleCount((count) => Math.min(count + 3, replies.length))} className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground">
                    نمایش پاسخ‌های بیشتر ({(replies.length - visibleCount).toLocaleString("fa-IR")} باقی‌مانده)
                  </button>
                )}
                <button type="button" onClick={() => setExpanded(false)} className="text-xs text-muted-foreground transition-colors hover:text-foreground">
                  بستن پاسخ‌ها
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function CommentItem({
  c,
  onReply,
  formatDate,
  isReply,
  isAuthenticated,
}: {
  c: ProductComment;
  onReply: () => void;
  formatDate: (d: string) => string;
  isReply?: boolean;
  isAuthenticated: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const [reportOpen, setReportOpen] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutsideClick = (event: MouseEvent | TouchEvent) => {
      const target = event.target;
      if (target instanceof Node && menuRef.current && !menuRef.current.contains(target)) {
        setMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("click", handleOutsideClick, true);
    document.addEventListener("touchstart", handleOutsideClick, true);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("click", handleOutsideClick, true);
      document.removeEventListener("touchstart", handleOutsideClick, true);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [menuOpen]);
  const [reportReason, setReportReason] = useState("");
  const [reportError, setReportError] = useState("");
  const [reportSuccess, setReportSuccess] = useState("");
  const [reporting, setReporting] = useState(false);

  const submitReport = async () => {
    if (!isAuthenticated || reporting) return;
    setReporting(true);
    setReportError("");
    setReportSuccess("");
    try {
      const result = await reportProductComment({ data: { commentId: c.id, reason: reportReason.trim() } });
      setReportSuccess(result.detail || "گزارش شما ثبت شد و برای بررسی ارسال شد.");
      setReportOpen(false);
      setReportReason("");
    } catch (error) {
      setReportError(error instanceof Error ? error.message : "ثبت گزارش انجام نشد. دوباره تلاش کنید.");
    } finally {
      setReporting(false);
    }
  };

  return (
    <article className={`bg-background pb-6 ${isReply ? "mr-auto w-[85%] border-b border-border pb-4" : "w-full border-b border-border"}`} dir="rtl">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 font-medium text-primary ${isReply ? "h-7 w-7 text-xs" : "h-9 w-9 text-sm"}`}>
            {(c.user || "ک").charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className={`${isReply ? "text-xs" : "text-sm"} font-semibold`}>{c.user}</span>
              {!c.is_deleted && c.rate != null && (
                <span className="inline-flex items-center gap-1">
                  <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">{c.rate}</span>
                  <Stars value={c.rate} />
                </span>
              )}
              {!c.is_deleted && <span className="text-xs font-medium text-green-600 dark:text-green-400">خریدار</span>}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{formatDate(c.create_date)}</p>
          </div>
        </div>
        {!c.is_deleted && (
          <div ref={menuRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              aria-label="گزینه‌های دیدگاه"
              aria-expanded={menuOpen}
              title="گزینه‌های دیدگاه"
              className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <MoreVertical className="h-4 w-4" />
            </button>
            {menuOpen && (
              <div className="absolute left-0 top-full z-20 mt-1 min-w-32 rounded-md border border-border bg-popover p-1 shadow-md">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setReportOpen((open) => !open);
                    setReportError(isAuthenticated ? "" : "برای گزارش دیدگاه ابتدا وارد حساب کاربری شوید.");
                  }}
                  className="flex w-full items-center gap-2 rounded px-3 py-2 text-right text-xs text-foreground hover:bg-muted"
                >
                  <Flag className="h-3.5 w-3.5" />
                  گزارش دیدگاه
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      <div className={isReply ? "mr-12 mt-3" : "mr-12 mt-3"}>
        <p className={`${isReply ? "text-xs" : "text-sm"} leading-relaxed`}>{c.text}</p>
        {!c.is_deleted && (
          <div className="mt-3 flex justify-start" dir="ltr">
            <button type="button" onClick={onReply} className="flex items-center gap-1 text-xs text-primary hover:underline" dir="rtl">
              <CornerDownLeft className="h-3 w-3" />
              پاسخ
            </button>
          </div>
        )}
      </div>
      {reportSuccess && <p role="status" className="mr-12 mt-2 text-xs text-green-700 dark:text-green-400">{reportSuccess}</p>}
      {reportOpen && (
        <div className="mr-12 mt-3 max-w-xl rounded-lg border border-border bg-muted/30 p-3">
          <label className="mb-2 block text-xs font-medium" htmlFor={`product-comment-report-${c.id}`}>دلیل گزارش (اختیاری)</label>
          <textarea
            id={`product-comment-report-${c.id}`}
            value={reportReason}
            onChange={(event) => setReportReason(event.target.value)}
            maxLength={1000}
            rows={2}
            placeholder="توضیح دهید چرا این دیدگاه را گزارش می‌کنید..."
            className="w-full rounded-md border border-input bg-background p-2 text-sm outline-none focus:ring-1 focus:ring-ring"
            disabled={!isAuthenticated || reporting}
          />
          {reportError && <p role="alert" className="mt-2 text-xs text-destructive">{reportError}</p>}
          <div className="mt-2 flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => { setReportOpen(false); setReportError(""); }}>انصراف</Button>
            {isAuthenticated && <Button type="button" size="sm" onClick={submitReport} disabled={reporting}>{reporting ? "در حال ارسال..." : "ارسال گزارش"}</Button>}
          </div>
        </div>
      )}
    </article>
  );
}
