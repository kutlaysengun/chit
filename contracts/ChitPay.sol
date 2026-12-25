// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title ChitPay - native-token payments that carry their request number
/// @notice Testnet demo. No owner, no fees; payments are forwarded in the same call.
contract ChitPay {
    event Paid(bytes32 indexed requestId, address indexed payer, address indexed payee, uint256 amount);

    error NothingSent();
    error BadPayee();
    error AlreadyPaid();
    error TransferFailed();

    /// @notice Payer of each settled request, keyed by keyOf(). Zero means unpaid.
    mapping(bytes32 => address) public payerOf;

    /// @notice The key binds the request to its payee and exact amount.
    function keyOf(bytes32 requestId, address payee, uint256 amount) public pure returns (bytes32) {
        return keccak256(abi.encode(requestId, payee, amount));
    }

    function isPaid(bytes32 requestId, address payee, uint256 amount) external view returns (bool) {
        return payerOf[keyOf(requestId, payee, amount)] != address(0);
    }

    /// @notice Pays `payee` the sent amount for `requestId`. Each request can be paid once.
    function pay(bytes32 requestId, address payable payee) external payable {
        if (msg.value == 0) revert NothingSent();
        if (payee == address(0) || payee == address(this)) revert BadPayee();
        bytes32 key = keyOf(requestId, payee, msg.value);
        if (payerOf[key] != address(0)) revert AlreadyPaid();
        payerOf[key] = msg.sender;
        emit Paid(requestId, msg.sender, payee, msg.value);
        (bool ok, ) = payee.call{value: msg.value}("");
        if (!ok) revert TransferFailed();
    }
}
