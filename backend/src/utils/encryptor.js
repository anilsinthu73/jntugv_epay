const crypto = require('crypto');

class AES256 {
    // Encrypts plaintext using AES 128bit key and CBC mode
    encrypt(input, key) {
        const iv = key.slice(0, 16);
        const cipher = crypto.createCipheriv("aes-128-cbc", key.slice(0, 16), iv);
        let encrypted = cipher.update(input, 'utf8', 'base64');
        encrypted += cipher.final('base64');
        return encrypted;
    }

    // Decrypts cipherText using AES 128bit key and CBC mode
    decrypt(cipherText, key) {
        const iv = key.slice(0, 16);
        const decipher = crypto.createDecipheriv("aes-128-cbc", key.slice(0, 16), iv);
        let decryptedData = decipher.update(cipherText, 'base64', 'utf8');
        decryptedData += decipher.final('utf8');
        return decryptedData;
    }
}

module.exports = AES256;