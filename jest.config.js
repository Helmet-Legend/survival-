module.exports = {
  preset: '@react-native/jest-preset',
  // Les autres fichiers de __tests__ sont des utilitaires partagés.
  testMatch: ['**/__tests__/**/*.test.[jt]s?(x)'],
  // lucide-react-native expose du .mjs à la condition « react-native » :
  // Jest utilise sa version CommonJS, identique.
  moduleNameMapper: {
    // Moteur JSX traduisant les textes (babel.config.js).
    '^fenrir-i18n/(.*)$': '<rootDir>/src/i18n/$1',
    '^lucide-react-native$':
      '<rootDir>/node_modules/lucide-react-native/dist/cjs/lucide-react-native.js',
  },
};
