// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {ERC721URIStorage} from "@openzeppelin/contracts/token/ERC721/extensions/ERC721URIStorage.sol";
import {ERC721Utils} from "@openzeppelin/contracts/token/ERC721/utils/ERC721Utils.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

interface IERC5192 {
    event Locked(uint256 tokenId);
    function locked(uint256 tokenId) external view returns (bool);
}

contract OutsydTicket is ERC721URIStorage, AccessControl, IERC5192 {
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");
    error NonTransferable();
    error InvalidTicketTransfer();

    constructor(address admin, address minter) ERC721("Outsyd Tickets", "OUTSYD") {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(MINTER_ROLE, minter);
    }

    function mint(address recipient, uint256 tokenId, string calldata uri) external onlyRole(MINTER_ROLE) {
        _safeMint(recipient, tokenId);
        _setTokenURI(tokenId, uri);
        emit Locked(tokenId);
    }

    function locked(uint256 tokenId) external view returns (bool) {
        _requireOwned(tokenId);
        return true;
    }

    function ticketTransfersEnabled() external pure returns (bool) {
        return true;
    }

    function transferTicket(address from, address recipient, uint256 tokenId) external onlyRole(MINTER_ROLE) {
        if (_requireOwned(tokenId) != from || recipient == address(0) || recipient == from) revert InvalidTicketTransfer();
        super._update(recipient, tokenId, address(0));
        ERC721Utils.checkOnERC721Received(_msgSender(), from, recipient, tokenId, "");
    }

    function _update(address to, uint256 tokenId, address auth) internal override returns (address) {
        if (_ownerOf(tokenId) != address(0)) revert NonTransferable();
        return super._update(to, tokenId, auth);
    }

    function supportsInterface(bytes4 interfaceId) public view override(ERC721URIStorage, AccessControl) returns (bool) {
        return interfaceId == type(IERC5192).interfaceId || super.supportsInterface(interfaceId);
    }
}
