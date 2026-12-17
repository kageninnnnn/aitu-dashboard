'use strict';
const { JSDOM } = require('jsdom');
const { window } = new JSDOM('');
global.DOMParser = window.DOMParser;

function parseHTML(html) {
  return new window.DOMParser().parseFromString(html, 'text/html');
}

module.exports = { parseHTML, lib: require('../aitu-dashboard.user.js') };
