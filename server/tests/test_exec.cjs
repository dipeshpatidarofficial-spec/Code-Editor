const executeCode = require('../src/services/codeExecution.service');

async function run() {
    const originalUrl = process.env.CODE_EXECUTION_API_URL;
    delete process.env.CODE_EXECUTION_API_URL;

    try {
        await executeCode('javascript', 'console.log("hello test");');
        console.error('Unexpected success: execution should fail when CODE_EXECUTION_API_URL is missing.');
        process.exitCode = 1;
    } catch (err) {
        console.log('Expected failure for missing CODE_EXECUTION_API_URL:', err.message);
    } finally {
        if (originalUrl) {
            process.env.CODE_EXECUTION_API_URL = originalUrl;
        } else {
            delete process.env.CODE_EXECUTION_API_URL;
        }
    }
}

run();
