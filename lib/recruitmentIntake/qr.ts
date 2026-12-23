import QRCode from "qrcode";

/** Encodes the invitation locally; the token is never sent to an image service. */
export function createInvitationQr(url: string) {
  const matrix = QRCode.create(url, {errorCorrectionLevel: "M"}).modules;
  const size = matrix.size + 8;
  let path = "";
  for (let row = 0; row < matrix.size; row++) {
    for (let column = 0; column < matrix.size; column++) {
      if (matrix.get(row, column)) path += `M${column + 4} ${row + 4}h1v1h-1z`;
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="320" height="320" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path fill="#000" d="${path}"/></svg>`;
  return {size, path, svg};
}
