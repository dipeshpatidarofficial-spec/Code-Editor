const executeCodeService = require('../services/codeExecution.service');

async function executeCodeController(language, code) {
    console.log('Execution controller called');
    return executeCodeService(language, code);
}

module.exports = executeCodeController;
