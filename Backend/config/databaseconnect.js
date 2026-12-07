const mongoose = require('mongoose');
require('dotenv').config();

mongoose.set("strictQuery", false);

const dbconnect = async () => {
  try {
    await mongoose.connect(process.env.LINK, {
      maxPoolSize: 50,
      minPoolSize: 5,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
      family: 4, 
    });
    console.log("Database connected successfully");
  } catch (error) {
    console.error('❌ DB ERROR:', error);
    process.exit(1);
  }
};

module.exports = dbconnect;