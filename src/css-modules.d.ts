// CSS Modules export their locally scoped class names. This declaration
// also supports type-checking the UI outside the Next.js build.
declare module "*.module.css" {
  const classes: Readonly<Record<string, string>>;
  export default classes;
}
