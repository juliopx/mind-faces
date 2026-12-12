/** A file's text, as Vite gives it for `?raw`: the code samples the page shows are the files it runs. */
declare module '*?raw' {
  const text: string;
  export default text;
}
