const crypto = require("crypto");
const SBIChecksum = require("../src/utils/encryptor");

// Verbatim from the bank-supplied NodeJS_encryption.txt (SBIChecksum).
const bank = {
  encrypt(input, key) {
    const iv = key.slice(0, 16);
    const cipher = crypto.createCipheriv("aes-128-cbc", key.slice(0, 16), iv);
    let encrypted = cipher.update(input, "utf8", "base64");
    encrypted += cipher.final("base64");
    return encrypted;
  },
  decrypt(cipherText, key) {
    const iv = key.slice(0, 16);
    const decipher = crypto.createDecipheriv("aes-128-cbc", key.slice(0, 16), iv);
    let decryptedData = decipher.update(cipherText, "base64", "utf8");
    decryptedData += decipher.final("utf8");
    return decryptedData;
  },
};

// Sample key and request string from the bank-supplied sbi_request.txt (UAT values).
const key = "pWhMnIEMc4q6hKdi2Fx50Ii8CKAoSIqv9ScSpwuMHM4=";
const singleRequest = [
  "1000605", "DOM", "IN", "INR", "10", "NA",
  "https://test.sbiepay.sbi/secure/sucess3.jsp", "https://test.sbiepay.sbi/secure/fail3.jsp",
  "SBIEPAY", "4573243383", "5", "NB", "ONLINE", "ONLINE",
].join("|");
const multiAccount = "10|INR|TESTSETTLEMENT";
const aes = new SBIChecksum();

test.each([["EncryptTrans", singleRequest], ["MultiAccountInstructionDtls", multiAccount]])(
  "%s ciphertext is byte-identical to the bank reference implementation",
  (_, plain) => {
    const ours = aes.encrypt(plain, key);
    expect(ours).toBe(bank.encrypt(plain, key));
    expect(bank.decrypt(ours, key)).toBe(plain);
    expect(aes.decrypt(bank.encrypt(plain, key), key)).toBe(plain);
  },
);

test("the key is used as a raw string (first 16 characters), not base64-decoded", () => {
  const raw = Buffer.from(key.slice(0, 16), "utf8");
  const cipher = crypto.createCipheriv("aes-128-cbc", raw, raw);
  const expected = cipher.update(singleRequest, "utf8", "base64") + cipher.final("base64");
  expect(aes.encrypt(singleRequest, key)).toBe(expected);
});

test("a bank-encrypted double-verification packet decrypts and parses to the order", async () => {
  const previous = process.env.SBI_ENCRYPTION_KEY_BASE64;
  process.env.SBI_ENCRYPTION_KEY_BASE64 = key;
  try {
    jest.doMock("../src/models", () => ({ Payment: {}, sequelize: {} }));
    jest.doMock("epay_nodejs_sdk", () => ({ SBIEPayClient: jest.fn() }));
    const service = require("../src/services/paymentService");
    const packet = "1000356|4560849246012|SUCCESS|IN|INR|Test User|JNTUGV1781846903180|300|Payment Successful|SBIT|198949|2026-06-19 10:58:35|NB|10003562026061908848|1000356|8.50^1.53||||||||||";
    const decoded = await service.decodeReturnPayload(bank.encrypt(packet, key));
    expect(decoded.orderInfo).toEqual({
      orderStatus: "SUCCESS",
      orderRefNumber: "JNTUGV1781846903180",
      orderAmount: "300",
    });
    expect(decoded.parsed).toMatchObject({ atrn: "4560849246012", bankReferenceNumber: "198949", gstPaid: "1.53" });
  } finally {
    if (previous === undefined) delete process.env.SBI_ENCRYPTION_KEY_BASE64;
    else process.env.SBI_ENCRYPTION_KEY_BASE64 = previous;
  }
});
