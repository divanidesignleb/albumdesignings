const fs = require('fs');
try {
    const html = fs.readFileSync('next.html', 'utf8');
    const match = html.match(/<script>([\s\S]*?)<\/script>/);
    if (!match) {
        console.error('No script tag found');
        process.exit(1);
    }
    fs.writeFileSync('check_script.js', match[1]);
    console.log('Script extracted to check_script.js');
} catch (err) {
    console.error(err);
    process.exit(1);
}
