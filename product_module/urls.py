from django.urls import path

from product_module import views

urlpatterns = [
    path("manage/", views.ProductAdminListView.as_view(), name="product-admin-list"),
    path("manage/comments/", views.ProductAdminCommentsView.as_view(), name="product-admin-comments"),
    path("manage/comments/<int:pk>/", views.ProductAdminCommentsView.as_view(), name="product-admin-comment-detail"),
    path("manage/comment-reports/", views.ProductCommentReportListView.as_view(), name="product-comment-report-list"),
    path("manage/comment-reports/<int:pk>/", views.ProductCommentReportDetailView.as_view(), name="product-comment-report-detail"),
    path("comments/<int:pk>/report/", views.ProductCommentReportCreateView.as_view(), name="product-comment-report-create"),
    path("manage/options/", views.ProductAdminTaxonomyView.as_view(), name="product-admin-options"),
    path("manage/options/attributes/", views.ProductAdminAttributeSearchView.as_view(), name="product-admin-attribute-search"),
    path("manage/options/attributes/<int:pk>/", views.ProductAdminAttributeDeleteView.as_view(), name="product-admin-attribute-delete"),
    path("manage/options/attribute-values/<int:pk>/", views.ProductAdminAttributeValueDeleteView.as_view(), name="product-admin-attribute-value-delete"),
    path("manage/options/categories/<int:pk>/", views.ProductAdminCategoryDeleteView.as_view(), name="product-admin-category-delete"),
    path("manage/options/brands/<int:pk>/", views.ProductAdminBrandDeleteView.as_view(), name="product-admin-brand-delete"),
    path("manage/<int:pk>/image/", views.ProductAdminImageView.as_view(), name="product-admin-image"),
    path("manage/<int:pk>/images/", views.ProductAdminGalleryView.as_view(), name="product-admin-gallery"),
    path("manage/<int:pk>/images/<int:image_id>/", views.ProductAdminGalleryView.as_view(), name="product-admin-gallery-detail"),
    path("manage/<int:pk>/", views.ProductAdminDetailView.as_view(), name="product-admin-detail"),
    path("favorites/", views.FavoritesView.as_view(), name="product-favorites"),
    path("filters/", views.ProductFilterOptionsView.as_view(), name="product-filter-options"),
    path("categories/", views.CategoryListView.as_view(), name="product-categories"),
    path("", views.ProductListView.as_view(), name="products"),
    path("<int:product_id>/comments/", views.ProductCommentListCreateView.as_view(), name="product-comments"),
    path("<slug:slug>/", views.ProductDetailGeneric.as_view(), name="products-detail"),
]
