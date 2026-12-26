'use strict'

class XboxClient {
  constructor () {
    throw new Error('Xbox services are unavailable in this offline build')
  }
}

module.exports = { XboxClient }
