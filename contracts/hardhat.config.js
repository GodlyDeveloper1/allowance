require("@nomicfoundation/hardhat-toolbox");

// No private keys here. Deployment happens from the web app through your browser wallet.
module.exports = {
  solidity: { version: "0.8.24", settings: { optimizer: { enabled: true, runs: 200 }, viaIR: true } },
  networks: {
    // INTERVAL=1 mines a block every second so "confirmations" advance in local agent demos.
    hardhat: process.env.INTERVAL ? { mining: { auto: true, interval: 1000 } } : {},
    hskTestnet: { url: "https://testnet.hsk.xyz", chainId: 133 },
    hskMainnet: { url: "https://mainnet.hsk.xyz", chainId: 177 },
  },
};

// Use the npm solc build when the compiler download host is unreachable (offline/CI).
if (process.env.SOLCJS) {
  const { subtask } = require("hardhat/config");
  const { TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD } = require("hardhat/builtin-tasks/task-names");
  subtask(TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD, async () => ({
    compilerPath: require.resolve("solc/soljson.js"), isSolcJs: true, version: "0.8.24", longVersion: require("solc").version(),
  }));
}
