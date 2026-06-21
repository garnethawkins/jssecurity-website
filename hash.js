const bcrypt = require('bcrypt');

const password = process.argv[2];

if (!password) {
    console.error('Please provide a password to hash. Usage: node hash.js <password>');
    process.exit(1);
}

bcrypt.hash(password, 10).then(hash => console.log(hash));