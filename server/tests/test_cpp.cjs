const executeCode = require('../src/services/codeExecution.service');

async function run() {
    const originalUrl = process.env.CODE_EXECUTION_API_URL;
    process.env.CODE_EXECUTION_API_URL = 'http://127.0.0.1:65535/invalid';

    try {
        await executeCode('cpp', '#include <iostream>\nusing namespace std;\nint main() { cout << "Hello C++ test!" << endl; return 0; }');
        console.error('Unexpected success: execution should fail for an invalid API URL.');
        process.exitCode = 1;
    } catch (err) {
        console.log('Expected failure for invalid CODE_EXECUTION_API_URL:', err.message);
    } finally {
        if (originalUrl) {
            process.env.CODE_EXECUTION_API_URL = originalUrl;
        } else {
            delete process.env.CODE_EXECUTION_API_URL;
        }
    }
}

run();
