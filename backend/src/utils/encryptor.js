const crypto = require('crypto');

// SBI ePay hosted-form cipher, identical to the bank-supplied NodeJS sample (SBIChecksum).
// AES-128-CBC: the first 16 characters of the key string are used as both key and IV
// (the key is NOT base64-decoded); output/input is base64.
// Used for EncryptTrans, MultiAccountInstructionDtls and the encrypted browser return (encData).
class SBIChecksum {
    encrypt(input, key) {
        const iv = key.slice(0, 16);
        const cipher = crypto.createCipheriv("aes-128-cbc", key.slice(0, 16), iv);
        let encrypted = cipher.update(input, 'utf8', 'base64');
        encrypted += cipher.final('base64');
        return encrypted;
    }

    decrypt(cipherText, key) {
        const iv = key.slice(0, 16);
        const decipher = crypto.createDecipheriv("aes-128-cbc", key.slice(0, 16), iv);
        let decryptedData = decipher.update(cipherText, 'base64', 'utf8');
        decryptedData += decipher.final('utf8');
        return decryptedData;
    }
}

module.exports = SBIChecksum;