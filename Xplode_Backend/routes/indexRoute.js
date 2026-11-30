const express = require("express");
const router = express.Router()

router.get("/", (req,res)=>{
  res.send("Hello World")
})

// Lightweight liveness check for external monitors. It does not query MongoDB.
router.get("/health", (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.status(200).json({ status: "ok" });
});

module.exports=router
