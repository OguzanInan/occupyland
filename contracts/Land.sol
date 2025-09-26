// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

contract Land is ERC721, Ownable {
    uint256 public immutable totalParcels;
    string private _baseTokenURI;
    mapping(address => bool) public isMinter;

    constructor(uint256 _totalParcels, string memory baseURI)
        ERC721("OccupyLand", "LAND")
        Ownable(msg.sender)
    {
        require(_totalParcels > 0, "totalParcels=0");
        totalParcels = _totalParcels;
        _baseTokenURI = baseURI;
    }

    function _baseURI() internal view override returns (string memory) {
        return _baseTokenURI;
    }

    function setMinter(address account, bool allowed) external onlyOwner {
        isMinter[account] = allowed;
    }

    function safeMint(address to, uint256 tokenId) external {
        require(msg.sender == owner() || isMinter[msg.sender], "not minter");
        require(tokenId > 0 && tokenId <= totalParcels, "invalid id");
        require(_ownerOf(tokenId) == address(0), "minted");
        _safeMint(to, tokenId);
    }

    function gameTransfer(address from, address to, uint256 tokenId) external {
        require(msg.sender == owner() || isMinter[msg.sender], "not minter");
        require(ownerOf(tokenId) == from, "from not owner");
        _transfer(from, to, tokenId);
    }

    // ===== 便于前端在本地环境查询而不触发 revert =====
    function exists(uint256 tokenId) external view returns (bool) {
        return _ownerOf(tokenId) != address(0);
    }

    function ownerOfOrZero(uint256 tokenId) external view returns (address) {
        return _ownerOf(tokenId);
    }
}


