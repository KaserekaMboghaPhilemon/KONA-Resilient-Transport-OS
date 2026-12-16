const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// H3 is used by server services only and its package contains files Metro need not crawl.
config.resolver.blockList = [
  ...(config.resolver.blockList ?? []),
  /[/\\]node_modules[/\\]h3-js[/\\]/,
  /[/\\]design-reference[/\\]/,
];

module.exports = config;
