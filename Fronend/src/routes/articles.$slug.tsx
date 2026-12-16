import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useSuspenseQuery, queryOptions, useQueryClient, useQuery } from "@tanstack/react-query";
import {
  Calendar,
  User as UserIcon,
  ArrowRight,
  MessageCircle,
  CornerDownLeft,
  Clock,
  Share2,
  Link2,
  BookOpen,
  Tag,
  MoreVertical,
  Flag,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { Mark, mergeAttributes } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import TextAlign from "@tiptap/extension-text-align";
import { TableKit } from "@tiptap/extension-table";
import { getArticle, getArticles, getArticleComments, createArticleComment, getManagedArticle, getArticleCmsCapabilities, reportArticleComment } from "@/lib/shop/api";
import type { Article } from "@/lib/shop/types";
import { Button } from "@/components/ui/button";
import type { ArticleComment } from "@/lib/shop/types";

const articleQueryOptions = (slug: string, previewId?: number) =>
  queryOptions({
    queryKey: ["articles", "detail", slug, previewId ?? null],
    queryFn: async () => previewId
      ? await getManagedArticle({ data: { articleId: previewId } }) as unknown as Article
      : getArticle({ data: { slug } }),
  });

const commentsQueryOptions = (slug: string, preview = false) =>
  queryOptions({
    queryKey: ["articles", "comments", slug, preview],
    queryFn: () => preview ? Promise.resolve([]) : getArticleComments({ data: { slug } }),
  });

const articlesListQueryOptions = (preview = false) => queryOptions({
  queryKey: ["articles", "list", preview],
  queryFn: () => preview ? Promise.resolve([]) : getArticles({ data: {} }),
});

export const Route = createFileRoute("/articles/$slug")({
  validateSearch: (search: Record<string, unknown>) => ({
    previewId: typeof search.previewId === "string" && /^\d+$/.test(search.previewId)
      ? Number(search.previewId)
      : typeof search.previewId === "number" && Number.isInteger(search.previewId) ? search.previewId : undefined,
  }),
  loaderDeps: ({ search }) => ({ previewId: search.previewId }),
  loader: async ({ context, params, deps }) => {
    const previewId = deps.previewId;
    const article = await context.queryClient.ensureQueryData(articleQueryOptions(params.slug, previewId));
    if (!previewId) context.queryClient.ensureQueryData(commentsQueryOptions(article.slug));
    if (!previewId) await context.queryClient.ensureQueryData(articlesListQueryOptions());
    return article;
  },
  head: ({ loaderData }) =>
    loaderData
      ? {
          meta: [
            { title: `${loaderData.title} | مجله فروشگاه` },
            { name: "description", content: loaderData.short_description },
            { property: "og:title", content: loaderData.title },
            { property: "og:description", content: loaderData.short_description },
            { property: "og:type", content: "article" },
            { name: "twitter:card", content: "summary_large_image" },
            ...(loaderData.image
              ? [
                  { property: "og:image", content: loaderData.image },
                  { name: "twitter:image", content: loaderData.image },
                ]
              : []),
          ],
        }
      : { meta: [{ title: "مقاله" }, { name: "robots", content: "noindex" }] },
  component: ArticleDetailPage,
  notFoundComponent: () => (
    <div className="container-shop py-20 text-center" dir="rtl">
      <h1 className="text-2xl font-bold">مقاله پیدا نشد</h1>
    </div>
  ),
});

const formatDate = (d?: string) => d ? new Intl.DateTimeFormat("fa-IR", { year: "numeric", month: "long", day: "numeric" }).format(new Date(d)) : "تاریخ نامشخص";
const MEDIA_BASE_URL = (import.meta.env.VITE_MEDIA_BASE_URL || "http://localhost:8000").replace(/\/$/, "");

function mapArticleImages(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(mapArticleImages);
  if (!value || typeof value !== "object") return value;
  const node = value as Record<string, unknown>;
  const mapped = Object.fromEntries(Object.entries(node).map(([key, item]) => [key, mapArticleImages(item)]));
  if (mapped.type === "image" && mapped.attrs && typeof mapped.attrs === "object") {
    const attrs = mapped.attrs as Record<string, unknown>;
    if (typeof attrs.src === "string" && attrs.src.startsWith("/")) mapped.attrs = { ...attrs, src: `${MEDIA_BASE_URL}${attrs.src}` };
  }
  return mapped;
}

const ArticleTextStyle = Mark.create({
  name: "textStyle",
  addAttributes() {
    return {
      fontSize: { default: null, parseHTML: (element) => element.style.fontSize || null, renderHTML: (attributes) => attributes.fontSize ? { style: `font-size: ${attributes.fontSize}` } : {} },
      color: { default: null, parseHTML: (element) => element.style.color || null, renderHTML: (attributes) => attributes.color ? { style: `color: ${attributes.color}` } : {} },
      backgroundColor: { default: null, parseHTML: (element) => element.style.backgroundColor || null, renderHTML: (attributes) => attributes.backgroundColor ? { style: `background-color: ${attributes.backgroundColor}` } : {} },
    };
  },
  parseHTML() { return [{ tag: "span[style]" }]; },
  renderHTML({ HTMLAttributes }) { return ["span", mergeAttributes(HTMLAttributes), 0]; },
});

function RichArticleBody({ content }: { content: Record<string, unknown> }) {
  const editor = useEditor({
    extensions: [StarterKit.configure({ heading: { levels: [2, 3, 4] }, link: { openOnClick: false, autolink: false, linkOnPaste: false, defaultProtocol: "", HTMLAttributes: { rel: "noopener noreferrer", class: "text-blue-600 no-underline cursor-pointer" } } }), ArticleTextStyle, TextAlign.configure({ types: ["heading", "paragraph"], alignments: ["left", "center", "right"] }), TableKit, Image.configure({ inline: false, allowBase64: false })],
    content: mapArticleImages(content) as never,
    editable: false,
    immediatelyRender: false,
    editorProps: { attributes: { dir: "rtl", class: "prose prose-lg max-w-none text-[15px] text-[#111827] text-right leading-9 [&_ul]:list-disc [&_ul]:pr-6 [&_ol]:list-decimal [&_ol]:pr-6 [&_li]:my-1 [&_blockquote]:border-r-4 [&_blockquote]:border-primary [&_blockquote]:bg-muted/50 [&_blockquote]:px-4 [&_blockquote]:py-2 [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-border [&_th]:bg-muted [&_th]:p-2 [&_td]:border [&_td]:border-border [&_td]:p-2 [&_a]:!text-blue-600 [&_a]:!no-underline [&_a]:cursor-pointer prose-img:rounded-xl" } },
  });
  return (
    <div onClickCapture={(event) => {
      const target = event.target as HTMLElement;
      const anchor = target.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;
      const rawHref = anchor.getAttribute("href") || "";
      const firstPathSegment = rawHref.split(/[?#]/, 1)[0].split("/")[0];
      const looksLikeDomain = (firstPathSegment.includes(".") && !firstPathSegment.startsWith(".")) || firstPathSegment.startsWith("localhost:");
      const destination = !/^(?:https?:|mailto:|tel:)/i.test(rawHref) && looksLikeDomain ? `https://${rawHref}` : anchor.href;
      event.preventDefault();
      if (anchor.getAttribute("target") === "_blank") {
        window.open(destination, "_blank", "noopener,noreferrer");
      } else {
        window.location.assign(destination);
      }
    }}>
      <EditorContent editor={editor} />
    </div>
  );
}

const toFa = (n: number) => new Intl.NumberFormat("fa-IR").format(n);
const countArticleComments = (items: ArticleComment[]): number => items.reduce((total, item) => total + 1 + countArticleComments(item.replies ?? []), 0);

function useReadingProgress() {
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const onScroll = () => {
      const h = document.documentElement;
      const total = h.scrollHeight - h.clientHeight;
      setProgress(total > 0 ? Math.min(100, (h.scrollTop / total) * 100) : 0);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return progress;
}

function ArticleDetailPage() {
  const { slug } = Route.useParams();
  const { previewId } = Route.useSearch();
  const isPreview = !!previewId;
  const { data: article } = useSuspenseQuery(articleQueryOptions(slug, previewId));
  if (!article) throw notFound();

  const { data: comments } = useSuspenseQuery(commentsQueryOptions(article.slug, isPreview));
  const { data: allArticles } = useSuspenseQuery(articlesListQueryOptions(isPreview));
  const capabilities = useQuery({ queryKey: ["cms", "capabilities"], queryFn: () => getArticleCmsCapabilities(), enabled: !isPreview });
  const canManageComments = !!capabilities.data?.permissions.moderate_comments;
  const progress = useReadingProgress();
  const [copied, setCopied] = useState(false);

  const categoryName = isPreview ? "پیش‌نمایش" : typeof article.category === "string"
    ? article.category
    : Array.isArray(article.category)
      ? article.category[0]?.title ?? "بدون دسته‌بندی"
      : article.category?.title ?? "بدون دسته‌بندی";
  const authorName = typeof article.author === "string"
    ? article.author
    : [article.author.first_name, article.author.last_name].filter(Boolean).join(" ") || article.author.username;

  const paragraphs = useMemo(
    () => article.content.split("\n\n").map((p) => p.trim()).filter(Boolean),
    [article.content],
  );
  const readingMinutes = Math.max(1, Math.round(article.content.split(/\s+/).length / 200));

  const related = allArticles
    .filter((a) => a.slug !== article.slug)
    .sort((a) => {
      const cat = typeof a.category === "string" ? a.category : Array.isArray(a.category) ? a.category[0]?.title : a.category?.title;
      return cat === categoryName ? -1 : 1;
    })
    .slice(0, 4);

  const share = async () => {
    const url = typeof window !== "undefined" ? window.location.href : "";
    if (navigator.share) {
      try {
        await navigator.share({ title: article.title, text: article.short_description, url });
        return;
      } catch {
        /* کاربر لغو کرد */
      }
    }
    await navigator.clipboard?.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  console.log("article: ",article);
  console.log("related: ",related);

  return (
    <div dir="rtl">
      {isPreview && <div className="border-b border-amber-300 bg-amber-50 px-4 py-3 text-center text-sm font-medium text-amber-900">پیش‌نمایش مقاله — این صفحه فقط برای بررسی مدیران است و مقاله هنوز در سایت منتشر نشده است.</div>}
      {/* نوار پیشرفت مطالعه */}
      <div className="fixed inset-x-0 top-0 z-50 h-0.5 bg-transparent">
        <div className="h-full bg-primary transition-[width] duration-150" style={{ width: `${progress}%` }} />
      </div>

      {/* هدر مقاله */}
      <header className="border-b border-border bg-secondary/40">
        <div className="container-shop py-8">
          <nav className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Link to="/" className="hover:text-primary">
              خانه
            </Link>
            <span>/</span>
            <Link to="/articles" className="hover:text-primary">
              مقاله‌ها
            </Link>
            <span>/</span>
            <span className="text-foreground">{categoryName}</span>
          </nav>

          <div className="mt-5 grid gap-8 lg:grid-cols-[minmax(0,1fr)_420px] lg:items-center">
            <div>
              <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
                <Tag className="h-3 w-3" />
                {categoryName}
              </span>
              <h1 className="mt-4 text-3xl font-bold leading-tight text-foreground md:text-4xl">
                {article.title}
              </h1>
              <p className="mt-4 max-w-2xl text-base leading-8 text-muted-foreground">
                {article.short_description}
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
                {typeof article.author === "string" ? (
                  <span className="flex items-center gap-1.5 font-medium text-foreground">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-primary"><UserIcon className="h-4 w-4" /></span>
                    {authorName}
                  </span>
                ) : (
                  <Link to="/users/$username" params={{ username: article.author.username }} className="flex items-center gap-1.5 font-medium text-foreground transition-colors hover:text-primary">
                    <span className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-primary/10 text-primary">
                      {article.author.avatar ? <img src={article.author.avatar} alt={authorName} className="h-full w-full object-cover" /> : <UserIcon className="h-4 w-4" />}
                    </span>
                    {authorName}
                  </Link>
                )}
                <span className="flex items-center gap-1.5">
                  <Calendar className="h-4 w-4" />
                  {formatDate(article.pub_date || article.published_at || article.created_at)}
                </span>
                <span className="flex items-center gap-1.5">
                  <Clock className="h-4 w-4" />
                  {toFa(readingMinutes)} دقیقه مطالعه
                </span>
                <button
                  type="button"
                  onClick={() =>
                    document.getElementById("comments")?.scrollIntoView({ behavior: "smooth" })
                  }
                  className="flex items-center gap-1.5 font-medium text-primary hover:underline"
                >
                  <MessageCircle className="h-4 w-4" />
                  {toFa(countArticleComments(comments))} دیدگاه
                </button>

              </div>
            </div>

            {article.image && (
              <div className="overflow-hidden rounded-2xl border border-border bg-secondary">
                <img
                  src={article.image}
                  alt={article.title}
                  className="aspect-[16/10] w-full object-cover"
                />
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="container-shop py-8">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_280px]">
          {/* متن مقاله */}
          <div className="min-w-0">
            <article className="max-w-3xl">
              {article.content_json ? (
                <RichArticleBody content={article.content_json} />
              ) : (
                <>
                  <p className="border-r-4 border-primary bg-secondary/50 px-5 py-4 text-base leading-8 text-foreground">
                    {paragraphs[0] ?? article.short_description}
                  </p>
                  <div className="mt-6 space-y-5 text-base leading-9 text-foreground/90">
                    {paragraphs.slice(1).map((p, i) => <p key={i}>{p}</p>)}
                  </div>
                </>
              )}

              <div className="mt-10 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card p-4">
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <UserIcon className="h-5 w-5" />
                  </span>
                  <div>
                    <p className="text-sm font-bold text-foreground">{authorName}</p>
                    <p className="text-xs text-muted-foreground">نویسنده در مجله فروشگاه</p>
                  </div>
                </div>
                <Button variant="outline" size="sm" onClick={share} className="rounded-md">
                  {copied ? <Link2 className="ml-2 h-4 w-4" /> : <Share2 className="ml-2 h-4 w-4" />}
                  {copied ? "لینک کپی شد" : "اشتراک‌گذاری"}
                </Button>
              </div>

              {related.length > 0 && (
                <section className="mt-14 border-t border-border pt-10">
                  <h2 className="flex items-center gap-2 text-xl font-bold text-foreground">
                    <BookOpen className="h-5 w-5 text-primary" />
                    مقاله‌های پیشنهادی
                  </h2>
                  <div className="mt-4 grid gap-4 sm:grid-cols-3">
                    {related.slice(0, 3).map((a) => (
                      <Link
                        key={a.id}
                        to="/articles/$slug"
                        params={{ slug: a.slug }}
                        className="group overflow-hidden rounded-xl border border-border bg-card"
                      >
                        <img
                          src={a.image || "/placeholder.svg"}
                          alt={a.title}
                          loading="lazy"
                          className="aspect-[16/10] w-full object-cover"
                        />
                        <div className="p-3">
                          <p className="line-clamp-2 text-sm font-medium leading-6 text-foreground group-hover:text-primary">
                            {a.title}
                          </p>
                          <p className="mt-1.5 text-[11px] text-muted-foreground">
                            {formatDate(a.pub_date || a.published_at || a.created_at)}
                          </p>
                        </div>
                      </Link>
                    ))}
                  </div>
                </section>
              )}

              {!isPreview && <CommentsSection slug={article.slug} articleId={article.id} comments={comments} canManageComments={canManageComments} />}

            </article>
          </div>

          {/* سایدبار */}
          <aside className="lg:self-start">
            <div className="space-y-5 lg:sticky lg:top-28">
              <Link
                to="/articles"
                className="flex items-center gap-1 text-sm font-medium text-primary hover:underline"
              >
                <ArrowRight className="h-4 w-4" />
                بازگشت به مقاله‌ها
              </Link>

              {related.length > 0 && (
                <div className="rounded-xl border border-border bg-card p-4">
                  <h2 className="flex items-center gap-2 text-sm font-bold text-foreground">
                    <BookOpen className="h-4 w-4 text-primary" />
                    مقاله‌های مرتبط
                  </h2>
                  <div className="mt-3 space-y-3">
                    {related.map((a) => (
                      <Link
                        key={a.id}
                        to="/articles/$slug"
                        params={{ slug: a.slug }}
                        className="group flex gap-3"
                      >
                        <img
                          src={a.image || "/placeholder.svg"}
                          alt={a.title}
                          loading="lazy"
                          className="h-16 w-20 shrink-0 rounded-lg object-cover"
                        />
                        <div className="min-w-0">
                          <p className="line-clamp-2 text-xs font-medium leading-5 text-foreground group-hover:text-primary">
                            {a.title}
                          </p>
                          <p className="mt-1 text-[11px] text-muted-foreground">{formatDate(a.pub_date)}</p>
                        </div>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-dashed border-border p-4 text-xs leading-6 text-muted-foreground">
                این مطلب برایتان مفید بود؟ آن را با دوستانتان به اشتراک بگذارید یا دیدگاه خود را در انتهای
                صفحه بنویسید.
              </div>

              {/* جایگاه تبلیغات */}
              <div className="flex h-[320px] flex-col items-center justify-center gap-2 rounded-xl border border-border bg-secondary/50 p-4 text-center">
                <span className="rounded-full bg-background px-2 py-0.5 text-[10px] text-muted-foreground">
                  تبلیغات
                </span>
                <p className="text-xs text-muted-foreground">جایگاه آگهی تبلیغاتی</p>
              </div>

              <div className="flex h-[200px] flex-col items-center justify-center gap-2 rounded-xl border border-border bg-secondary/50 p-4 text-center">
                <span className="rounded-full bg-background px-2 py-0.5 text-[10px] text-muted-foreground">
                  تبلیغات
                </span>
                <p className="text-xs text-muted-foreground">جایگاه آگهی تبلیغاتی</p>
              </div>

            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}

function CommentsSection({ slug, articleId, comments, canManageComments }: { slug: string; articleId: number; comments: ArticleComment[]; canManageComments: boolean }) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; message: string } | null>(null);
  const [reportFeedback, setReportFeedback] = useState<{ kind: "success" | "error"; message: string } | null>(null);
  const [reportTarget, setReportTarget] = useState<number | null>(null);
  const [reportReason, setReportReason] = useState("");
  const [reporting, setReporting] = useState(false);
  const commentInputRef = useRef<HTMLTextAreaElement>(null);

  const totalComments = countArticleComments(comments);
  const findComment = (items: ArticleComment[], id: number): ArticleComment | undefined => {
    for (const item of items) {
      if (item.id === id) return item;
      const nested = findComment(item.replies ?? [], id);
      if (nested) return nested;
    }
    return undefined;
  };
  const replyTarget = replyTo === null ? undefined : findComment(comments, replyTo);

  const submitReport = async (event: React.FormEvent) => {
    event.preventDefault();
    if (reportTarget === null || reporting) return;
    setReporting(true);
    setReportFeedback(null);
    try {
      const result = await reportArticleComment({ data: { commentId: reportTarget, reason: reportReason.trim() } });
      setReportTarget(null);
      setReportReason("");
      setReportFeedback({ kind: "success", message: result.detail || "گزارش شما ثبت شد." });
    } catch (error) {
      setReportFeedback({ kind: "error", message: error instanceof Error ? error.message : "ثبت گزارش انجام نشد." });
    } finally {
      setReporting(false);
    }
  };

  const handleReply = (commentId: number) => {
    setReplyTo(commentId);
    requestAnimationFrame(() => {
      commentInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      commentInputRef.current?.focus({ preventScroll: true });
    });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanText = text.trim();
    if (!cleanText || submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const result = await createArticleComment({
        data: { slug, text: cleanText, parent: replyTo },
      });
      setText("");
      setReplyTo(null);
      setFeedback({ kind: "success", message: result.detail || "دیدگاه شما ثبت شد و پس از بررسی نمایش داده می‌شود." });
      await qc.invalidateQueries({ queryKey: ["articles", "comments", slug] });
    } catch (error) {
      setFeedback({
        kind: "error",
        message: error instanceof Error
          ? error.message
          : "ثبت دیدگاه انجام نشد. لطفاً دوباره تلاش کنید.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section id="comments" className="mt-14 scroll-mt-28 border-t border-border pt-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-xl font-bold">
          <MessageCircle className="h-5 w-5" />
          دیدگاه‌ها ({toFa(totalComments)})
        </h2>
        {canManageComments && (
          <Link
            to="/admin-comments"
            search={{ article: articleId }}
            className="text-sm font-medium text-primary hover:underline"
          >
            مدیریت دیدگاه‌های این مقاله
          </Link>
        )}
      </div>

      <form onSubmit={submit} className="mt-6">
        {replyTo && (
          <div className="mb-2 flex items-center justify-between rounded-md bg-secondary px-3 py-2 text-xs">
            <span>
              در حال پاسخ به {replyTarget
                ? ([replyTarget.user.first_name, replyTarget.user.last_name].filter(Boolean).join(" ") || replyTarget.user.username)
                : `دیدگاه #${toFa(replyTo)}`}
            </span>
            <button type="button" onClick={() => setReplyTo(null)} className="text-primary hover:underline">
              انصراف
            </button>
          </div>
        )}
        <textarea
          ref={commentInputRef}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (feedback) setFeedback(null);
          }}
          placeholder="دیدگاه خود را بنویسید..."
          rows={3}
          maxLength={2000}
          className="w-full resize-none rounded-md border border-input bg-background p-3 text-sm outline-none focus-visible:ring-1 focus-visible:ring-ring"
        />
        {feedback && (
          <p role="status" className={`mt-2 text-sm ${feedback.kind === "success" ? "text-emerald-600" : "text-destructive"}`}>
            {feedback.message}
          </p>
        )}
        <div className="mt-3 flex justify-end">
          <Button type="submit" size="sm" className="rounded-md" disabled={submitting || !text.trim()}>
            {submitting ? "در حال ارسال..." : "ثبت دیدگاه"}
          </Button>
        </div>
      </form>

      {reportTarget !== null && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !reporting) { setReportTarget(null); setReportReason(""); } }}>
          <form onSubmit={submitReport} role="dialog" aria-modal="true" aria-labelledby="report-comment-title" className="w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h3 id="report-comment-title" className="text-base font-semibold">گزارش دیدگاه</h3>
              <button type="button" onClick={() => { setReportTarget(null); setReportReason(""); setReportFeedback(null); }} disabled={reporting} className="text-xs text-muted-foreground hover:text-foreground">انصراف</button>
            </div>
            <p className="mb-3 text-xs text-muted-foreground">گزارش شما برای بررسی به مدیران ارسال می‌شود.</p>
            <textarea
              value={reportReason}
              onChange={(event) => setReportReason(event.target.value)}
              maxLength={1000}
              rows={4}
              placeholder="دلیل گزارش را بنویسید (اختیاری)"
              className="w-full rounded-md border border-input bg-background p-3 text-sm outline-none focus-visible:ring-1 focus-visible:ring-ring"
            />
            {reportFeedback && <p role={reportFeedback.kind === "error" ? "alert" : "status"} className={`mt-2 text-sm ${reportFeedback.kind === "success" ? "text-emerald-600" : "text-destructive"}`}>{reportFeedback.message}</p>}
            <div className="mt-4 flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" disabled={reporting} onClick={() => { setReportTarget(null); setReportReason(""); }}>انصراف</Button>
              <Button type="submit" size="sm" disabled={reporting}>
                {reporting ? "در حال ارسال..." : "ارسال گزارش"}
              </Button>
            </div>
          </form>
        </div>
      )}

      <div className="mt-8 space-y-6">
        {comments.length === 0 ? (
          <p className="text-sm text-muted-foreground">هنوز دیدگاهی ثبت نشده. اولین نفر باشید.</p>
        ) : (
          comments.map((comment) => (
            <CommentThread key={comment.id} comment={comment} onReply={handleReply} onReport={(id) => { setReportFeedback(null); setReportReason(""); setReportTarget(id); }} />
          ))
        )}
      </div>
    </section>
  );
}

function flattenCommentReplies(comment: ArticleComment): ArticleComment[] {
  const replies: ArticleComment[] = [];
  const collect = (items: ArticleComment[]) => {
    for (const item of items) {
      replies.push(item);
      collect(item.replies ?? []);
    }
  };
  collect(comment.replies ?? []);
  return replies.sort((a, b) =>
    new Date(a.create_date).getTime() - new Date(b.create_date).getTime() || a.id - b.id
  );
}

/*
 * روش قبلی نمایش تو‌در‌تو؛ برای بازگشت به نمایش سلسله‌مراتبی:
 *
 * function CommentThread({ comment, onReply, isNested = false }: { comment: ArticleComment; onReply: (id: number) => void; isNested?: boolean }) {
 *   return (
 *     <div className="space-y-3">
 *       <CommentItem c={comment} onReply={() => onReply(comment.id)} onReport={() => onReport(comment.id)} />
 *       {comment.replies?.length > 0 && (
 *         <div className={isNested ? "space-y-3" : "mr-8 space-y-3 border-r-2 border-border pr-4"}>
 *           {comment.replies.map((reply) => (
 *             <CommentThread key={reply.id} comment={reply} onReply={onReply} isNested />
 *           ))}
 *         </div>
 *       )}
 *     </div>
 *   );
 * }
 */

function CommentThread({ comment, onReply, onReport }: { comment: ArticleComment; onReply: (id: number) => void; onReport: (id: number) => void }) {
  const replies = flattenCommentReplies(comment).filter((reply) => reply.status === "approved");
  const approvedReplyCount = replies.length;
  const [expanded, setExpanded] = useState(false);
  const [visibleCount, setVisibleCount] = useState(3);
  const visibleReplies = replies.slice(0, visibleCount);

  return (
    <div className="space-y-3">
      <CommentItem c={comment} onReply={() => onReply(comment.id)} onReport={() => onReport(comment.id)} />
      {approvedReplyCount > 0 && (
        <div className="mr-8">
          {!expanded ? (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              نمایش پاسخ‌ها ({toFa(approvedReplyCount)})
            </button>
          ) : (
            <div className="space-y-3">
              {visibleReplies.map((reply) => (
                <CommentItem key={reply.id} c={reply} onReply={() => onReply(reply.id)} onReport={() => onReport(reply.id)} isReply />
              ))}
              <div className="flex flex-wrap items-center gap-4">
                {visibleCount < replies.length && (
                  <button
                    type="button"
                    onClick={() => setVisibleCount((count) => Math.min(count + 3, replies.length))}
                    className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                  >
                    نمایش پاسخ‌های بیشتر ({toFa(replies.length - visibleCount)} باقی‌مانده)
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  className="text-xs text-muted-foreground transition-colors hover:text-foreground"
                >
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

function CommentItem({ c, onReply, onReport, isReply = false }: { c: ArticleComment; onReply: () => void; onReport: () => void; isReply?: boolean }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) {
        setMenuOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [menuOpen]);

  return (
    <div className={`rounded-lg border p-4 ${isReply ? "border-[#eeeeee] bg-[#f5f6f7] dark:border-[#383838] dark:bg-[#202020]" : "border-border bg-card"}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          {c.is_deleted || c.status !== "approved" || !c.user.id ? (
            <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 text-sm font-medium text-primary">
              {c.user.avatar ? <img src={c.user.avatar} alt="" className="h-full w-full object-cover" /> : (c.is_deleted || c.status !== "approved" ? "د" : (c.user.first_name || c.user.username || "ک")).charAt(0).toUpperCase()}
            </div>
          ) : (
            <Link to="/users/$username" params={{ username: c.user.username }} aria-label={`مشاهده پروفایل ${c.user.username}`} className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 text-sm font-medium text-primary hover:ring-2 hover:ring-primary/40">
              {c.user.avatar ? <img src={c.user.avatar} alt="" className="h-full w-full object-cover" /> : (c.user.first_name || c.user.username || "ک").charAt(0).toUpperCase()}
            </Link>
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {c.is_deleted || c.status !== "approved" || !c.user.id ? (
                <p className="text-sm font-medium">کاربر حذف‌شده</p>
              ) : (
                <Link to="/users/$username" params={{ username: c.user.username }} className="text-sm font-medium transition-colors hover:text-primary">{[c.user.first_name, c.user.last_name].filter(Boolean).join(" ") || c.user.username}</Link>
              )}
              {c.parent_is_reply && c.parent_user && <span className="text-xs text-muted-foreground">در پاسخ به {[c.parent_user.first_name, c.parent_user.last_name].filter(Boolean).join(" ") || c.parent_user.username}</span>}
            </div>
            <p className="text-xs text-muted-foreground">{formatDate(c.create_date)}</p>
          </div>
        </div>
        {!c.is_deleted && c.status === "approved" && <div ref={menuRef} className="relative shrink-0">
          <button type="button" onClick={() => setMenuOpen((open) => !open)} aria-label="گزینه‌های دیدگاه" title="گزینه‌های دیدگاه" className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
            <MoreVertical className="h-4 w-4" />
          </button>
          {menuOpen && <div className="absolute left-0 top-full z-20 mt-1 min-w-36 rounded-md border border-border bg-popover p-1 shadow-lg">
            <button type="button" onClick={() => { setMenuOpen(false); onReport(); }} className="flex w-full items-center gap-2 rounded px-3 py-2 text-right text-xs hover:bg-muted">
              <Flag className="h-3.5 w-3.5" /> گزارش دیدگاه
            </button>
          </div>}
        </div>}
      </div>
      <p className="mt-3 text-sm leading-relaxed">{c.text}</p>
      <div className="mt-3 flex justify-start" dir="ltr">
        <button type="button" onClick={onReply} className="flex items-center gap-1 text-xs text-primary hover:underline" dir="rtl">
          <CornerDownLeft className="h-3 w-3" /> پاسخ
        </button>
      </div>
    </div>
  );
}
