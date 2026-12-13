const path = require('path');
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * « fenrir-i18n » : moteur JSX traduisant les textes (babel.config.js).
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */
const config = {
  resolver: {
    extraNodeModules: {
      'fenrir-i18n': path.resolve(__dirname, 'src/i18n'),
    },
  },
};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
