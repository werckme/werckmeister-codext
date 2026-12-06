const fs = require('fs');
const path = require('path');

/** verovio (LGPL) is shipped unmodified as a separate file, the score view loads it on demand */
class CopyVerovioPlugin {
  apply(compiler) {
    compiler.hooks.afterEmit.tap('CopyVerovioPlugin', () => {
      const source = require.resolve('verovio');
      fs.copyFileSync(source, path.join(compiler.options.output.path, path.basename(source)));
    });
  }
}

module.exports = {
  entry: './WebViewApp/main.tsx',
  mode: 'development',
  output: {
    path: path.resolve('./WebViewApp/', 'dist'),
    filename: 'WebViewApp.dist.js'
  },
  plugins: [new CopyVerovioPlugin()],
  resolve: {
    extensions: ['.tsx', '.ts', '.js']
  },
  module: {
    rules: [
      {
        test: /\.tsx?$/,
        exclude: /node_modules/,
        use: {
          loader: 'ts-loader',
          options: {
            configFile: path.resolve(__dirname, 'WebViewApp/tsconfig.json')
          }
        }
      }
    ]
  }
};
