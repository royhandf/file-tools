/// <reference types="svelte" />
/// <reference types="vite/client" />

declare module 'upng-js' {
  const UPNG: {
    encode(
      imgs: ArrayBuffer[],
      w: number,
      h: number,
      cnum: number,
      dels?: number[]
    ): ArrayBuffer;
  };
  export default UPNG;
}
