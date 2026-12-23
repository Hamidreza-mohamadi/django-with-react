import { createFileRoute, notFound, Link, useRouter } from "@tanstack/react-router";
import { useSuspenseQuery, queryOptions } from "@tanstack/react-query";
import { Minus, Plus, ShoppingCart, Truck, ShieldCheck, RotateCcw, Store, Package, CreditCard, Headphones, Heart } from "lucide-react";
import { useState } from "react";
import { getProduct, getProductComments, getProducts, getManagedProduct, getProductAdminOptions } from "@/lib/shop/api";
import type { Product } from "@/lib/shop/types";
import { useCart } from "@/hooks/use-cart";
import { useAuth } from "@/hooks/use-auth";
import { useFavorites } from "@/hooks/use-favorites";
import { Button } from "@/components/ui/button";
import { ProductComments } from "@/components/shop/ProductComments";
import { StarRating } from "@/components/shop/StarRating";
import { ProductCard } from "@/components/shop/ProductCard";

const productQueryOptions = (slug: string, previewId?: number) =>
  queryOptions({
    queryKey: ["products", "detail", slug, previewId ?? null],
    queryFn: async () => {
      const [detail, options] = await Promise.all([
        previewId ? getManagedProduct({ data: { productId: previewId } }) : getProduct({ data: { slug } }),
        getProductAdminOptions(),
      ]);
      if (!previewId) {
        const raw = detail as unknown as Product & { category?: Product["category"] | Product["category"][]; brand?: string | number | null };
        const rawCategory = Array.isArray(raw.category) ? raw.category[0] : raw.category;
        const categoryOptions = options.categories ?? [];
        const buildCategory = (categoryId: number, seen = new Set<number>()): Product["category"] => {
          if (seen.has(categoryId)) return undefined;
          const item = categoryOptions.find((option) => option.id === categoryId);
          if (!item) return undefined;
          const nextSeen = new Set(seen).add(categoryId);
          const parent = item.parent == null ? undefined : buildCategory(item.parent, nextSeen);
          return {
            id: item.id,
            name: item.title,
            title: item.title,
            slug: item.slug,
            is_active: item.is_active,
            parent,
          };
        };
        const category = rawCategory
          ? buildCategory(rawCategory.id) ?? { ...rawCategory, name: rawCategory.name || rawCategory.title || "" }
          : undefined;
        const brandOption = options.brands.find((item) => String(item.id) === String(raw.brand));
        const variantValues = (raw.variants ?? [])
          .filter((variant) => variant.is_active)
          .flatMap((variant) => variant.attribute_values ?? []);
        const specs = Array.from(
          variantValues.reduce((grouped, item) => {
            const values = grouped.get(item.title) ?? [];
            if (!values.includes(item.value)) values.push(item.value);
            grouped.set(item.title, values);
            return grouped;
          }, new Map<string, string[]>()).entries(),
          ([label, values]) => ({ label, value: values.join("، ") }),
        );
        return {
          ...raw,
          category,
          brand: brandOption?.title || (typeof raw.brand === "string" ? raw.brand : undefined),
          specs: specs.length ? specs : raw.specs,
          attribute_names: (raw.product_attributes ?? []).map((attribute: { title: string }) => attribute.title),
        } as Product;
      }
      const variants = (detail.variants ?? []).map((variant) => ({
        id: variant.id ?? 0,
        title: variant.title,
        sku: variant.sku,
        price: variant.price,
        regular_price: variant.price,
        stock: variant.inventory,
        is_active: variant.is_active,
        attribute_values: (options.attribute_values ?? [])
          .filter((value) => variant.attribute_values.includes(value.id))
          .map((value) => ({ id: value.id, attribute_id: value.attribute_id, title: value.attribute__title, value: value.value })),
      }));
      const categoryOptions = options.categories ?? [];
      const buildCategory = (categoryId: number, seen = new Set<number>()): Product["category"] => {
        if (seen.has(categoryId)) return undefined;
        const item = categoryOptions.find((option) => option.id === categoryId);
        if (!item) return undefined;
        const nextSeen = new Set(seen).add(categoryId);
        const parent = item.parent == null ? undefined : buildCategory(item.parent, nextSeen);
        return {
          id: item.id,
          name: item.title,
          title: item.title,
          slug: item.slug,
          is_active: item.is_active,
          parent,
        };
      };
      const categoryOption = categoryOptions.find((item) => detail.category_ids.includes(item.id));
      const category = categoryOption ? buildCategory(categoryOption.id) : undefined;
      const stock = variants.filter((variant) => variant.is_active).reduce((total, variant) => total + variant.stock, 0);
      const price = variants.filter((variant) => variant.is_active).reduce((lowest, variant) => Math.min(lowest, variant.price), Number.POSITIVE_INFINITY);
      const allVariantValues = variants
        .filter((variant) => variant.is_active)
        .flatMap((variant) => variant.attribute_values ?? []);
      const specs = Array.from(
        allVariantValues.reduce((grouped, item) => {
          const values = grouped.get(item.title) ?? [];
          if (!values.includes(item.value)) values.push(item.value);
          grouped.set(item.title, values);
          return grouped;
        }, new Map<string, string[]>()).entries(),
        ([label, values]) => ({ label, value: values.join("، ") }),
      );
      return {
        id: detail.id ?? previewId,
        name: detail.title,
        description: detail.description,
        slug: detail.slug,
        image: detail.image_url ?? undefined,
        images: detail.image_url ? [detail.image_url] : [],
        brand: options.brands.find((item) => item.id === detail.brand)?.title,
        category,
        price: Number.isFinite(price) ? price : 0,
        stock,
        is_available: detail.is_active && stock > 0,
        rating: detail.average_rating ?? 0,
        reviews_count: 0,
        variants,
        specs,
        attribute_names: (detail.product_attribute_ids ?? [])
          .map((id) => options.attributes.find((attribute) => attribute.id === id)?.title)
          .filter((title): title is string => Boolean(title)),
        created_at: detail.created_date,
      } as unknown as Product;
    },
  });

const productCommentsQueryOptions = (id: number, preview = false) =>
  queryOptions({
    queryKey: ["products", "comments", id, preview],
    queryFn: () => preview ? Promise.resolve([]) : getProductComments({ data: { productId: id } }),
  });

const relatedQueryOptions = () =>
  queryOptions({
    queryKey: ["products", "related", "all"],
    queryFn: () => getProducts({ data: {} }),
  });

export const Route = createFileRoute("/products/$productId")({
  validateSearch: (search: Record<string, unknown>) => ({
    previewId: typeof search.previewId === "string" && /^\d+$/.test(search.previewId)
      ? Number(search.previewId)
      : typeof search.previewId === "number" && Number.isInteger(search.previewId) ? search.previewId : undefined,
  }),
  loaderDeps: ({ search }) => ({ previewId: search.previewId }),
  loader: async ({ context, params, deps }) => {
    const previewId = deps.previewId;
    const product = await context.queryClient.ensureQueryData(productQueryOptions(params.productId, previewId));
    await Promise.all([
      context.queryClient.ensureQueryData(productCommentsQueryOptions(product.id, !!previewId)),
      context.queryClient.ensureQueryData(relatedQueryOptions()),
    ]);
  },
  component: ProductDetailPage,
  head: () => ({
    meta: [
      { title: "جزئیات محصول | فروشگاه" },
      { name: "description", content: "مشخصات کامل، تصاویر، ویژگی‌ها و نظرات خریداران این محصول." },
      { property: "og:title", content: "جزئیات محصول | فروشگاه" },
      { property: "og:description", content: "مشخصات کامل، تصاویر، ویژگی‌ها و نظرات خریداران این محصول." },
      { property: "og:type", content: "product" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  notFoundComponent: () => (
    <div className="container-shop py-20 text-center" dir="rtl">
      <h1 className="text-2xl font-bold">محصول پیدا نشد</h1>
      <p className="mt-2 text-muted-foreground">محصول مورد نظر شما وجود ندارد یا حذف شده است.</p>
    </div>
  ),
});

const formatPrice = (price: number) => new Intl.NumberFormat("fa-IR").format(price);

function ProductDetailPage() {
  
  const { productId } = Route.useParams();
  const { previewId } = Route.useSearch();
  const isPreview = !!previewId;
  const { data: product } = useSuspenseQuery(productQueryOptions(productId, previewId));
  const { data: comments } = useSuspenseQuery(productCommentsQueryOptions(product.id, isPreview));
  const { data: relatedPage } = useSuspenseQuery(relatedQueryOptions());
  const related = relatedPage?.results ?? [];
  const { addItem } = useCart();
  const { isAuthenticated, isLoading } = useAuth();
  const { isFavorite, toggleFavorite } = useFavorites();
  const router = useRouter();
  const [quantity, setQuantity] = useState(1);
  const gallery = product.images?.length ? product.images : [product.image || "/placeholder.svg"];
  const [activeImage, setActiveImage] = useState(gallery[0]);
  const [selectedVariantId, setSelectedVariantId] = useState<number | null>(null);
  const availableVariants = (product.variants ?? []).filter((variant) => variant.is_active);
  const selectedVariant = availableVariants.find((variant) => variant.id === selectedVariantId) ?? availableVariants.find((variant) => variant.stock > 0) ?? availableVariants[0];
  const selectedVariantSpecs = selectedVariant
    ? (product.attribute_names?.length
        ? product.attribute_names.map((label) => ({
            label,
            value: selectedVariant.attribute_values.find((item) => item.title === label)?.value?.trim() || "—",
          }))
        : selectedVariant.attribute_values.map((item) => ({ label: item.title, value: item.value?.trim() || "—" })))
    : product.specs ?? [];
  const displayPrice = selectedVariant?.price ?? product.price;
  const comparePrice = selectedVariant && selectedVariant.regular_price > displayPrice
    ? selectedVariant.regular_price
    : product.compare_price;


  if (!product) throw notFound();

  const ratedComments = comments.filter((comment) => comment.is_approved && !comment.parent && comment.rate != null && Number.isFinite(comment.rate) && comment.rate >= 1 && comment.rate <= 5);
  const rating = ratedComments.length
    ? ratedComments.reduce((sum, comment) => sum + (comment.rate ?? 0), 0) / ratedComments.length
    : product.rating ?? 0;
  const reviewsCount = comments.filter((comment) => comment.is_approved).length || product.reviews_count || 0;
  const discountPercent =
    comparePrice && comparePrice > displayPrice
      ? Math.round(((comparePrice - displayPrice) / comparePrice) * 100)
      : 0;
  const others = related.filter((p) => p.id !== product.id);
  const sameCategory = others.filter((p) => p.category?.slug === product.category?.slug);
  const suggestions = [
    ...sameCategory,
    ...others.filter((p) => !sameCategory.includes(p)),
  ].slice(0, 8);

  const scrollToComments = () => {
    document.getElementById("comments")?.scrollIntoView({ behavior: "smooth" });
  };

  const scrollToSpecs = () => {
    document.getElementById("product-specs")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }; 

  return (
    <div dir="rtl">
      {isPreview && <div className="border-b border-amber-300 bg-amber-50 px-4 py-3 text-center text-sm font-medium text-amber-900">پیش‌نمایش محصول — این صفحه فقط برای بررسی مدیران است و محصول هنوز لزوماً در فروشگاه منتشر نشده است.</div>}
      <div className="container-shop py-5" dir="rtl">
      {/* مسیر دسته‌بندی */}
      <nav className="mb-7 flex flex-wrap items-center gap-x-3 gap-y-2 bg-white py-3 text-[15px] text-muted-foreground">
        <Link to="/" className="transition-colors hover:text-sky-500">خانه</Link>
        <span className="text-muted-foreground/40">›</span>
        <Link to="/products" className="transition-colors hover:text-sky-500">دسته‌بندی</Link>
        {product.category && (() => {
          const ancestors: NonNullable<Product["category"]>[] = [];
          let current: Product["category"] = product.category;
          while (current) {
            ancestors.unshift(current);
            current = current.parent;
          }
          return ancestors.map((category) => (
            <span key={category.id} className="contents">
              <span className="text-muted-foreground/40">›</span>
              <Link
                to="/products"
                search={{ category: category.slug }}
                className={`transition-colors hover:text-sky-500 ${category.id === product.category?.id ? "font-medium text-foreground" : ""}`}
              >
                {category.title || category.name}
              </Link>
            </span>
          ));
        })()}
      </nav>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        {/* ستون محتوا: تصویر شناور در سمت راست، متن‌ها دور آن جریان دارند */}
        <div className="min-w-0">
          {/* تصاویر */}
          <div className="mb-5 lg:float-right lg:mb-4 lg:ml-6 lg:w-[420px]">
            <div className="overflow-hidden rounded-xl border border-border bg-secondary">
              <img
                src={activeImage}
                alt={product.name}
                className="aspect-square w-full object-cover"
              />
            </div>
            {gallery.length > 1 && (
              <div className="mt-3 grid grid-cols-5 gap-2">
                {gallery.map((src) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setActiveImage(src)}
                    aria-label="نمایش تصویر"
                    className={`overflow-hidden rounded-lg border-2 transition ${
                      activeImage === src ? "border-primary" : "border-border hover:border-primary/50"
                    }`}
                  >
                    <img src={src} alt={product.name} className="aspect-square w-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <h1 className="mt-8 text-2xl font-bold text-foreground md:mt-10 md:text-3xl">{product.name}</h1>

          {product.category && (
            <div className="mt-5 text-sm">
              <span className="text-muted-foreground">
                <span className="text-muted-foreground">دسته بندی: </span>
                <Link
                  to="/products"
                  search={{ category: product.category.slug }}
                  className="font-medium text-sky-500 hover:underline"
                >
                  {product.category.name}
                </Link>
              </span>
            </div>
          )}

          {product.brand && (
            <div className="mt-3.5 text-sm">
              <span className="text-muted-foreground">
                <span className="font-medium text-foreground">برند: {product.brand}</span>
              </span>
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
            <button
              type="button"
              onClick={scrollToComments}
              className="font-medium text-sky-500 hover:underline"
            >
              {formatPrice(reviewsCount)} نظر
            </button>

            <span className="text-muted-foreground/40">|</span>

            <StarRating rating={rating} size="md" />
          </div>
          {!!selectedVariantSpecs.length && (
            <button
              type="button"
              onClick={scrollToSpecs}
              className="mt-3.5 text-sm font-medium text-zinc-700 hover:text-zinc-900 hover:underline dark:text-zinc-300 dark:hover:text-zinc-100"
            >
              مشخصات محصول
            </button>
          )}

          {availableVariants.length > 1 && (
            <div className="mt-8">
              <h2 className="text-sm font-bold text-foreground">انتخاب تنوع محصول</h2>
              <div className="mt-2 flex flex-wrap gap-2">
                {availableVariants.map((variant) => {
                  const label = variant.title?.trim() || variant.attribute_values.map((item) => `${item.title}: ${item.value}`).join("، ") || variant.sku;
                  return (
                    <button
                      key={variant.id}
                      type="button"
                      disabled={variant.stock <= 0}
                      onClick={() => { setSelectedVariantId(variant.id); setQuantity((q) => Math.min(q, Math.max(1, variant.stock))); }}
                      className={`rounded-md border px-3 py-1.5 text-sm transition ${selectedVariant?.id === variant.id ? "border-primary font-medium text-primary" : "border-border text-muted-foreground hover:border-primary/50"} disabled:cursor-not-allowed disabled:opacity-40`}
                    >
                      {label}{variant.stock <= 0 ? " (ناموجود)" : ""}
                    </button>
                  );
                })}
              </div>
            </div>
          )}


          <div className="mt-8">
            <h2 className="text-sm font-bold text-foreground">توضیحات محصول</h2>
            <div className="product-rich-description prose prose-sm mt-2 max-w-none text-muted-foreground [&_ul]:list-disc [&_ul]:pr-6 [&_ol]:list-decimal [&_ol]:pr-6 [&_li]:my-1 [&_a]:text-primary [&_a]:underline [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-border [&_th]:bg-muted [&_th]:p-2 [&_td]:border [&_td]:border-border [&_td]:p-2 [&_blockquote]:border-r-4 [&_blockquote]:border-primary [&_blockquote]:bg-muted/50 [&_blockquote]:px-4 [&_blockquote]:py-2" dangerouslySetInnerHTML={{ __html: product.description || "" }} />
          </div>

            {!!selectedVariantSpecs.length && (
            <div id="product-specs" className="mt-8 scroll-mt-28 lg:clear-right">
              <h2 className="text-sm font-bold text-foreground">مشخصات محصول:</h2>
              <table className="mt-2 w-full border-collapse text-sm">
                <tbody>
                  {selectedVariantSpecs.map((spec, i) => (
                    <tr key={spec.label} className={i % 2 === 0 ? "bg-muted/50" : "bg-muted/15"}>
                      <th className="w-40 px-3 py-2.5 text-right font-medium text-zinc-700 dark:text-zinc-300">
                        {spec.label}:
                      </th>
                      <td className="px-3 py-2.5 text-foreground">
                        {spec.value}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* محصولات پیشنهادی */}
          {suggestions.length > 0 && (
            <section className="mt-10 border-t border-border pt-8 lg:clear-right">
              <h2 className="text-xl font-bold text-foreground">محصولات پیشنهادی</h2>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {suggestions.map((item) => (
                  <ProductCard key={item.id} product={item} compact />
                ))}
              </div>
            </section>
          )}

          {/* نظرات */}
          <div id="comments" className="scroll-mt-28">
            <ProductComments productId={product.id} />
          </div>
        </div>

        {/* سایدبار خرید */}
        <aside className="lg:h-full">
          <div className="rounded-xl border border-border bg-secondary/40 p-4 lg:sticky lg:top-28">


            <button
              type="button"
              onClick={() => {
                if (isPreview || isLoading) return;
                if (!isAuthenticated) {
                  router.navigate({ to: "/login", search: { redirect: "/products/" + product.slug }, replace: true });
                  return;
                }
                toggleFavorite(product);
              }}
              disabled={isPreview || isLoading}
              aria-pressed={isFavorite(product.id)}
              className="mb-4 inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-medium transition hover:border-primary hover:text-primary"
            >
              <Heart className={"h-4 w-4 " + (isFavorite(product.id) ? "fill-rose-500 text-rose-500" : "")} />
              {isFavorite(product.id) ? "حذف از علاقه‌مندی‌ها" : "افزودن به علاقه‌مندی‌ها"}
            </button>

            <div className="flex items-center gap-2 text-sm">
              <Store className="h-4 w-4 text-sky-500" />
              <span className="font-medium text-foreground">فروش و ارسال توسط فروشگاه</span>
            </div>

            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-foreground">
                {formatPrice(displayPrice)}
              </span>
              <span className="text-sm text-muted-foreground">تومان</span>
              {discountPercent > 0 && (
                <span className="rounded-md bg-green-600 px-2 py-0.5 text-xs font-bold text-white">
                  {formatPrice(discountPercent)}٪
                </span>
              )}
            </div>
            {comparePrice && comparePrice > displayPrice && (
              <div className="mt-1 flex items-center gap-2 text-sm">
                <span className="text-muted-foreground line-through">
                  {formatPrice(comparePrice)}
                </span>
                <span className="font-medium text-green-600">
                  {formatPrice(comparePrice - displayPrice)} تومان سود شما
                </span>
              </div>
            )}

            <p className="mt-2 flex items-center gap-2 text-sm font-medium">
              {Boolean(selectedVariant && selectedVariant.stock > 0 && product.is_available) ? (
                <>
                  <Package className={`h-4 w-4 ${selectedVariant!.stock < 4 ? "text-destructive" : "text-green-600"}`} />
                  <span className={selectedVariant!.stock < 4 ? "text-destructive" : "text-foreground"}>
                    {selectedVariant!.stock < 4
                      ? `فقط ${formatPrice(selectedVariant!.stock)} عدد در انبار`
                      : "موجود در انبار"}
                  </span>
                </>
              ) : (
                <>
                  <Package className="h-4 w-4 text-destructive" />
                  <span className="text-destructive">ناموجود</span>
                </>
              )}
            </p>


            <div className="mt-3">
              <span className="text-sm text-muted-foreground">تعداد</span>
              <div className="mt-1.5 flex items-center rounded-md border border-input bg-background">
                <button
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  className="flex h-11 w-11 items-center justify-center text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
                  disabled={quantity <= 1}
                  aria-label="کاهش تعداد"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="flex-1 text-center text-base font-bold">{quantity}</span>
                <button
                  onClick={() => setQuantity((q) => Math.min(selectedVariant?.stock ?? 1, q + 1))}
                  className="flex h-11 w-11 items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
                  aria-label="افزایش تعداد"
                  disabled={quantity >= (selectedVariant?.stock ?? 1)}
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between rounded-md bg-secondary px-3 py-2 text-sm">
              <span className="text-muted-foreground">مبلغ قابل پرداخت</span>
              <span className="font-bold text-foreground">
                {formatPrice(displayPrice * quantity)} تومان
              </span>
            </div>

            <Button
              size="lg"
              className="mt-3 w-full rounded-md text-base"
              onClick={() => {
                if (isLoading) return;
                if (!isAuthenticated) {
                  router.navigate({ to: "/login", search: { redirect: `/products/${product.slug}` }, replace: true });
                  return;
                }
                if (!selectedVariant) return;
                addItem(product, selectedVariant, quantity);
              }}
              disabled={isPreview || isLoading || !selectedVariant || selectedVariant.stock <= 0}
            >
              <ShoppingCart className="ml-2 h-5 w-5" />
              افزودن به سبد خرید
            </Button>

            <div className="mt-4 space-y-2 border-t border-border pt-3 text-sm">
              <div className="flex items-center gap-2 text-muted-foreground">
                <Truck className="h-4 w-4 text-sky-500" />
                ارسال سریع به سراسر کشور
              </div>
              <div className="flex items-center gap-2 text-muted-foreground">
                <ShieldCheck className="h-4 w-4 text-sky-500" />
                ضمانت اصالت و سلامت کالا
              </div>
              <div className="flex items-center gap-2 text-muted-foreground">
                <RotateCcw className="h-4 w-4 text-sky-500" />
                ۷ روز ضمانت بازگشت کالا
              </div>
              <div className="flex items-center gap-2 text-muted-foreground">
                <CreditCard className="h-4 w-4 text-sky-500" />
                پرداخت امن و درگاه معتبر
              </div>
              <div className="flex items-center gap-2 text-muted-foreground">
                <Headphones className="h-4 w-4 text-sky-500" />
                پشتیبانی ۷ روز هفته
              </div>
            </div>

            <div className="mt-3 rounded-md border border-dashed border-border p-3 text-xs leading-6 text-muted-foreground">
              سفارش‌های ثبت‌شده تا ساعت ۱۸ همان روز پردازش و ارسال می‌شوند.
            </div>
          </div>
        </aside>
      </div>
      </div>
    </div>
  );
}
