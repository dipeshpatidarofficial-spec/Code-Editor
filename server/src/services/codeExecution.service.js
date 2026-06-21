const axios = require('axios');

const DEFAULT_TIMEOUT_MS = 15000;

const LANGUAGE_MAP = {
    javascript: 'JS',
    js: 'JS',
    node: 'JS',
    'c++': 'cpp',
    cpp: 'cpp',
    python: 'python',
    py: 'python',
    java: 'java',
};

function createExecutionError(message, code) {
    const error = new Error(message);
    error.code = code;
    return error;
}

function getEnvValue(name) {
    const value = process.env[name];
    return typeof value === 'string' ? value.trim() : '';
}

function assertExecutionApiUrl() {
    const apiUrl = getEnvValue('CODE_EXECUTION_API_URL');
    if (!apiUrl) {
        throw createExecutionError('Execution API URL missing', 'CONFIG_ERROR');
    }

    let parsedUrl;
    try {
        parsedUrl = new URL(apiUrl);
    } catch {
        throw createExecutionError('Code Execution API URL is invalid.', 'CONFIG_ERROR');
    }

    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        throw createExecutionError('Code Execution API URL must use http or https.', 'CONFIG_ERROR');
    }

    return parsedUrl.toString();
}

function normalizeLanguage(language) {
    if (!language) return null;
    const key = String(language).toLowerCase();
    return LANGUAGE_MAP[key] || null;
}

function isEmptyValue(value) {
    return value === null || value === undefined || value === '';
}

function pickFirst(...values) {
    for (const value of values) {
        if (!isEmptyValue(value)) return value;
    }
    return '';
}

function getNestedValue(source, path) {
    if (!source || typeof source !== 'object') return undefined;
    return path.split('.').reduce((current, key) => {
        if (current && typeof current === 'object' && key in current) {
            return current[key];
        }
        return undefined;
    }, source);
}

function pickNested(source, paths) {
    for (const path of paths) {
        const value = getNestedValue(source, path);
        if (!isEmptyValue(value)) return value;
    }
    return '';
}

function normalizeText(value) {
    if (isEmptyValue(value)) return '';
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (Array.isArray(value)) {
        return value.map((item) => normalizeText(item)).filter(Boolean).join('\n');
    }
    if (typeof value === 'object') {
        const nestedMessage = pickFirst(value.text, value.message, value.output, value.error);
        if (!isEmptyValue(nestedMessage)) return normalizeText(nestedMessage);
        return JSON.stringify(value);
    }
    return String(value);
}

function classifyGenericError(message) {
    const text = String(message || '').toLowerCase();

    if (
        text.includes('compile') ||
        text.includes('syntax') ||
        text.includes('parse') ||
        text.includes('token') ||
        text.includes('semicolon') ||
        text.includes('cannot find symbol') ||
        text.includes('undeclared') ||
        text.includes('redeclared')
    ) {
        return 'compilation';
    }

    return 'runtime';
}

function hasRecognizedResponseShape(data) {
    if (!data || typeof data !== 'object') return false;

    const topLevelFields = [
        'stdout',
        'output',
        'stderr',
        'runtimeError',
        'compilationError',
        'compileError',
        'compileErrors',
        'error',
        'message',
        'detail',
        'details',
        'success',
        'status',
    ];

    if (topLevelFields.some((field) => field in data)) {
        return true;
    }

    const nestedFields = [
        'result.stdout',
        'run.stdout',
        'data.stdout',
        'execution.stdout',
        'result.stderr',
        'run.stderr',
        'data.stderr',
        'execution.stderr',
        'result.compileError',
        'result.compile.stderr',
        'result.runtimeError',
        'run.runtimeError',
        'execution.runtimeError',
    ];

    return nestedFields.some((path) => getNestedValue(data, path) !== undefined);
}

function normalizeApiPayload(data) {
    if (!hasRecognizedResponseShape(data)) {
        throw createExecutionError('Invalid response from code execution API.', 'INVALID_RESPONSE');
    }

    const stdout = pickFirst(
        data.stdout,
        data.output,
        pickNested(data, ['result.stdout', 'run.stdout', 'data.stdout', 'execution.stdout'])
    );
    const stderr = pickFirst(
        data.stderr,
        data.runtimeError,
        pickNested(data, ['result.stderr', 'run.stderr', 'data.stderr', 'execution.stderr'])
    );
    const compilationError = pickFirst(
        data.compilationError,
        data.compileError,
        data.compileErrors,
        pickNested(data, ['compile.stderr', 'compileError', 'result.compileError', 'result.compile.stderr', 'compile.stdout'])
    );
    const runtimeError = pickFirst(
        data.runtimeError,
        pickNested(data, ['result.runtimeError', 'run.runtimeError', 'execution.runtimeError'])
    );
    let error = pickFirst(data.error, data.message, data.detail, data.details);
    let errorType = data.errorType || null;

    if (!error && (compilationError || runtimeError || stderr)) {
        error = pickFirst(compilationError, runtimeError, stderr);
    }

    if (!errorType && error) {
        errorType = classifyGenericError(error);
    }

    const success =
        typeof data.success === 'boolean'
            ? data.success
            : !(compilationError || runtimeError || stderr || error);

    return {
        success,
        stdout: normalizeText(stdout),
        stderr: normalizeText(stderr),
        compilationError: normalizeText(compilationError),
        runtimeError: normalizeText(runtimeError),
        error: normalizeText(error),
        errorType,
    };
}

async function executeCode(language, code) {
    console.log('Execution service called');
    const apiUrl = assertExecutionApiUrl();

    const normalizedLanguage = normalizeLanguage(language);
    if (!normalizedLanguage) {
        throw createExecutionError(`Language not supported: ${language}`, 'UNSUPPORTED_LANGUAGE');
    }

    let response;
    try {
        console.log('Calling external API');
        response = await axios.post(
            apiUrl,
            {
                language: normalizedLanguage,
                code: String(code ?? ''),
            },
            {
                headers: {
                    'Content-Type': 'application/json',
                },
                timeout: DEFAULT_TIMEOUT_MS,
                validateStatus: () => true,
            }
        );
        console.log('External API response received');
    } catch (error) {
        if (error.code === 'ECONNABORTED' || error.code === 'ERR_CANCELED' || error.name === 'TimeoutError') {
            throw createExecutionError('Code execution request timed out.', 'TIMEOUT');
        }

        if (error.response) {
            throw createExecutionError(
                `Code execution API returned HTTP ${error.response.status}.`,
                'API_ERROR'
            );
        }

        if (error.request) {
            throw createExecutionError(
                'Unable to reach the code execution API.',
                'NETWORK_ERROR'
            );
        }

        throw createExecutionError(error.message || 'Unexpected code execution error.', 'UNKNOWN_ERROR');
    }

    if (response.status >= 500) {
        throw createExecutionError(
            response.data?.error || response.data?.message || 'Code execution API is currently unavailable.',
            'API_UNAVAILABLE'
        );
    }

    if (response.status >= 400) {
        const parsed = normalizeApiPayload(response.data);
        throw createExecutionError(
            parsed.error || `Code execution API returned HTTP ${response.status}.`,
            parsed.errorType || 'API_ERROR'
        );
    }

    const parsed = normalizeApiPayload(response.data);
    const hasError = !parsed.success || Boolean(parsed.compilationError || parsed.runtimeError || parsed.stderr || parsed.error);
    const output = parsed.stdout || parsed.compilationError || parsed.runtimeError || parsed.stderr || parsed.error || 'Executed successfully with no output.';

    if (hasError) {
        throw createExecutionError(
            parsed.error || parsed.compilationError || parsed.runtimeError || parsed.stderr || 'Code execution failed.',
            parsed.errorType || 'EXECUTION_ERROR'
        );
    }

    return {
        ...parsed,
        success: true,
        status: 'success',
        output,
        error: '',
        errorType: null,
    };
}

module.exports = executeCode;
