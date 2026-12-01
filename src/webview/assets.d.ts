/** esbuild inlines these files as strings (see `loader` in esbuild.js). */
declare module '*.css' {
  const content: string;
  export default content;
}

declare module '*.client.js' {
  const content: string;
  export default content;
}
