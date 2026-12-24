// fork: branding. Shared by the NitroUI and Expo bundlers, never shipped in the app.
const path = require("node:path");
const {
  brandCatalog,
  catalogAliases,
} = require("../../../packages/client-runtime/fork/brandCatalog.cjs");
const { brandModule } = require("../../../scripts/fork/brand.cjs");

const root = path.resolve(__dirname, "../../..");
const source =
  /^(?:apps\/mobile(?:-nitro)?|packages\/(?:client-runtime|shared|contracts))\/src\/.*\.tsx?$/;
const translation = /^apps\/mobile\/src\/i18n\/translations\/[\w-]+\.json$/;

// Upstream's widgets shorten its name to "T3" in what they say.
const widget =
  /^apps\/mobile(?:-nitro)?\/src\/widgets\/[sS]ubscriptionUsage\w*(?:\.android)?\.tsx?$/;
const brandWidget = (code) => code.replace(/(?<=\b(?:Open|in) |app: ")T3(?=[ "`])/g, "SproutCode");

let mobileAliases;
function brandSource(code, filename) {
  const relative = path.relative(root, filename);
  if (translation.test(relative)) {
    mobileAliases ??= catalogAliases(require("../../mobile/src/i18n/translations/en.json"));
    return brandCatalog(code, mobileAliases);
  }
  if (!source.test(relative) || relative.endsWith("/licenses.ts")) return code;
  return brandModule(widget.test(relative) ? brandWidget(code) : code, filename);
}

module.exports = function sproutBrand() {
  return {
    name: "sproutcode",
    transform(code, id) {
      const result = brandSource(code, id);
      return result === code ? null : result;
    },
  };
};
module.exports.brandSource = brandSource;
