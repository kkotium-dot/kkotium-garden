// The number stored as Product.naverProductId after POST /v2/products: the
// origin product number. '' when the response carries none.
export function registeredProductNo(result: any): string {
  return String(result?.productNo ?? result?.originProductNo ?? result?.id ?? '');
}
