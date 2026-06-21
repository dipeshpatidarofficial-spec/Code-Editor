require('dotenv').config();
const executeCode = require('../src/services/codeExecution.service');

async function run() {
    console.log('Running external Code Execution API smoke test for Java...');
    const result = await executeCode('java', 'public class Main { public static void main(String[] args) { System.out.println("Hello from API!"); } }');
    console.log(result);
}
run();
