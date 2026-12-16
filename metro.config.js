const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
if (!config.resolver.assetExts.includes('wasm')) {
  config.resolver.assetExts.push('wasm');
}

// H3 is used by server services only and its package contains files Metro need not crawl.
config.resolver.blockList = [
  ...(config.resolver.blockList ?? []),
  /[/\\]node_modules[/\\]h3-js[/\\]/,
  /[/\\]node_modules[/\\]expo-task-manager[/\\]android[/\\]/,
  /[/\\]design-reference[/\\]/,
];

module.exports = config;
