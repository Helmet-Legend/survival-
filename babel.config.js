module.exports = {
  presets: ['module:@react-native/babel-preset'],
  // Le JSX passe par src/i18n/jsx-runtime.ts : les textes affichés sont
  // traduits au rendu (voir src/i18n/translate.ts). Ce plugin s'exécute
  // avant celui du preset, qui ne trouve alors plus de JSX.
  plugins: [
    [
      '@babel/plugin-transform-react-jsx',
      { runtime: 'automatic', importSource: 'fenrir-i18n' },
    ],
  ],
};
